/**
 * Field Definitions Integration Tests
 * Tests POST /api/post-types/:postTypeId/fields CRUD operations
 */

import { INestApplication } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { Test } from '@nestjs/testing'
import { TypeOrmModule } from '@nestjs/typeorm'
import { ENTITIES } from '@app/database/entities'
import { LoggerModule } from 'nestjs-pino'
import request from 'supertest'
import { DataSource } from 'typeorm'

import { AclModule } from '@modules/acl/acl.module'
import { AuthModule } from '@modules/auth/auth.module'
import { PostTypesModule } from '@modules/post-types/post-types.module'
import { User } from '@modules/users/entities/user.entity'
import { UsersModule } from '@modules/users/users.module'

import { configureApp } from '@core/app/app.setup'
import { CacheService } from '@core/cache/services/cache.service'
import { EventsModule } from '@core/events'
import { SentryModule } from '@core/sentry'

import { UserFactory } from '../../factories/user.factory'
import { InMemoryCacheService } from '../../helpers/in-memory-cache.service'
import { resetDatabase } from '../../helpers/reset-database'
import { SeededRoles, seedRolesWithPermissions } from '../../helpers/role-seeder'
import { TestRedis } from '../../helpers/test-redis'
import { testConfig } from '../../test.config'

const TABLES_TO_TRUNCATE = [
  'post_content_attachments',
  'post_content_tags',
  'post_content_categories',
  'post_content',
  'field_definitions',
  'post_types',
  'sessions',
  'user_roles',
  'role_permissions',
  'users',
  'roles',
  'permissions'
]

describe('Field Definitions Integration Tests', () => {
  let app: INestApplication
  let dataSource: DataSource
  let adminUser: User
  let adminToken: string
  let regularToken: string
  let testCounter = 0
  let cacheStub: InMemoryCacheService
  let roles: SeededRoles
  let postTypeId: string

  const ADMIN_PASSWORD = 'Admin@123'
  const USER_PASSWORD = 'User@123'

  beforeAll(async () => {
    await TestRedis.createConnection()

    const moduleBuilder = Test.createTestingModule({
      imports: [
        EventsModule,
        SentryModule.forRoot(),
        ConfigModule.forRoot({
          isGlobal: true,
          load: [() => testConfig]
        }),
        LoggerModule.forRoot({
          pinoHttp: { level: 'silent' }
        }),
        TypeOrmModule.forRoot({
          type: 'postgres',
          host: process.env.TEST_DB_HOST,
          port: parseInt(process.env.TEST_DB_PORT || '5432'),
          username: process.env.TEST_DB_USERNAME,
          password: process.env.TEST_DB_PASSWORD,
          database: process.env.TEST_DB_NAME,
          entities: ENTITIES,
          synchronize: false,
          dropSchema: false,
          logging: false
        }),
        PostTypesModule,
        AuthModule,
        UsersModule,
        AclModule
      ]
    })

    cacheStub = new InMemoryCacheService()
    const moduleFixture = await moduleBuilder
      .overrideProvider(CacheService)
      .useValue(cacheStub)
      .compile()

    app = moduleFixture.createNestApplication()
    configureApp(app)

    dataSource = app.get(DataSource)
    await app.init()
  })

  beforeEach(async () => {
    testCounter++

    await resetDatabase(dataSource, TABLES_TO_TRUNCATE)
    await TestRedis.clearCache()
    await cacheStub.reset()

    roles = await seedRolesWithPermissions(dataSource)

    const userRepository = dataSource.getRepository(User)

    const newAdmin = await UserFactory.createWithHashedPassword({
      email: `admin${testCounter}@example.com`,
      name: 'Admin User',
      primaryRoleId: roles['super-admin'].id,
      password: ADMIN_PASSWORD
    })
    adminUser = await userRepository.save(newAdmin as User)

    const newUser = await UserFactory.createWithHashedPassword({
      email: `user${testCounter}@example.com`,
      name: 'Regular User',
      primaryRoleId: roles['user'].id,
      password: USER_PASSWORD
    })
    await userRepository.save(newUser as User)

    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: adminUser.email, password: ADMIN_PASSWORD })
    adminToken = adminLogin.body.data.accessToken

    const userLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: newUser.email, password: USER_PASSWORD })
    regularToken = userLogin.body.data.accessToken

    // Create a post type for testing
    const postTypeResponse = await request(app.getHttpServer())
      .post('/api/v1/post-types')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Product',
        slug: 'product',
        description: 'Products',
        icon: 'shopping-cart',
        singularLabel: 'Product',
        pluralLabel: 'Products'
      })
    postTypeId = postTypeResponse.body.data.id
  })

  afterAll(async () => {
    if (app) await app.close()
    await TestRedis.closeConnection()
  })

  describe('POST /api/post-types/:postTypeId/fields', () => {
    const validField = {
      name: 'price',
      label: 'Price',
      fieldType: 'currency',
      description: 'Product price',
      isRequired: true,
      displayOrder: 1,
      validationRules: {
        min: 0,
        decimals: 2
      }
    }

    it('should create field definition with admin token', async () => {
      const response = await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validField)
        .expect(201)

      expect(response.body.data).toMatchObject({
        name: 'price',
        label: 'Price',
        fieldType: 'currency',
        isRequired: true
      })
      expect(response.body.data).toHaveProperty('id')
    })

    it('should fail without authentication', async () => {
      await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields`)
        .send(validField)
        .expect(401)
    })

    it('should fail with regular user token', async () => {
      await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields`)
        .set('Authorization', `Bearer ${regularToken}`)
        .send(validField)
        .expect(403)
    })

    it('should validate field name format (snake_case)', async () => {
      const response = await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          ...validField,
          name: 'InvalidName'
        })
        .expect(400)

      expect(response.body.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: 'name', message: expect.stringContaining('snake_case') })
        ])
      )
    })

    it('should validate field type is valid enum', async () => {
      const response = await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          ...validField,
          fieldType: 'invalid_type'
        })
        .expect(400)

      expect(response.body.errors).toEqual(
        expect.arrayContaining([expect.objectContaining({ field: 'fieldType' })])
      )
    })

    it('should prevent duplicate field names in same post type', async () => {
      // Create first field
      await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validField)
        .expect(201)

      // Try duplicate
      const response = await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          ...validField,
          label: 'Different Label'
        })
        .expect(409)

      expect(response.body.detail).toContain('already exists')
    })

    it('should create field with all 25 field types', async () => {
      const fieldTypes = [
        'text',
        'textarea',
        'wysiwyg',
        'email',
        'url',
        'tel',
        'code',
        'number',
        'currency',
        'date',
        'datetime',
        'time',
        'checkbox',
        'radio',
        'select',
        'multiselect',
        'toggle',
        'file',
        'image',
        'gallery',
        'video',
        'relation',
        'user',
        'taxonomy',
        'color',
        'json',
        'repeater',
        'group'
      ]

      for (const fieldType of fieldTypes) {
        const response = await request(app.getHttpServer())
          .post(`/api/v1/post-types/${postTypeId}/fields`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            name: `field_${fieldType}`,
            label: `Field ${fieldType}`,
            fieldType,
            isRequired: false,
            ...(['radio', 'select', 'multiselect'].includes(fieldType) && {
              fieldOptions: { choices: ['a', 'b'] }
            })
          })
          .expect(201)

        expect(response.body.data.fieldType).toBe(fieldType)
      }
    })

    const createField = (body: object) =>
      request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'extra', label: 'Extra', ...body })

    it.each(['radio', 'select', 'multiselect'])('refuses a %s without choices', async fieldType => {
      for (const options of [{}, { fieldOptions: {} }, { fieldOptions: { choices: [] } }]) {
        const response = await createField({ fieldType, ...options }).expect(400)
        expect(response.body.detail).toContain('choices')
      }
    })

    it('refuses a taxonomy that does not exist, also in an update', async () => {
      const refused = await createField({
        fieldType: 'taxonomy',
        fieldOptions: { taxonomy: 'colours' }
      }).expect(400)
      expect(refused.body.detail).toContain('categories')

      const { body } = await createField({
        fieldType: 'taxonomy',
        fieldOptions: { taxonomy: 'tags', multiple: true }
      }).expect(201)
      await request(app.getHttpServer())
        .patch(`/api/v1/post-types/${postTypeId}/fields/${body.data.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ fieldOptions: { taxonomy: 'tag' } })
        .expect(400)
    })

    it('still lets other settings of an older field with an unknown taxonomy change', async () => {
      const { body } = await createField({ fieldType: 'taxonomy' }).expect(201)
      await dataSource.query(
        `UPDATE field_definitions SET "fieldOptions" = '{"taxonomy":"colours"}' WHERE id = $1`,
        [body.data.id]
      )
      await cacheStub.reset()
      await request(app.getHttpServer())
        .patch(`/api/v1/post-types/${postTypeId}/fields/${body.data.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ label: 'Colours' })
        .expect(200)
    })

    it('stores tags in an entry and gives them back', async () => {
      await createField({
        name: 'topics',
        fieldType: 'taxonomy',
        fieldOptions: { taxonomy: 'tags', multiple: true }
      }).expect(201)
      const [{ slug }] = await dataSource.query('SELECT slug FROM post_types WHERE id = $1', [
        postTypeId
      ])
      const save = (topics: unknown) =>
        request(app.getHttpServer())
          .post(`/api/v1/content/${slug}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ title: 'Tagged', field_data: { topics } })

      const saved = await save([3, 8]).expect(201)
      expect(saved.body.data.field_data.topics).toEqual([3, 8])
      const refused = await save(['not-a-tag']).expect(400)
      expect(refused.body.errors[0].code).toBe('INVALID_TAG_ID')
    })
  })

  describe('GET /api/post-types/:postTypeId/fields', () => {
    beforeEach(async () => {
      // Create multiple fields
      await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'price',
          label: 'Price',
          fieldType: 'currency',
          displayOrder: 2
        })

      await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'name',
          label: 'Name',
          fieldType: 'text',
          displayOrder: 1
        })
    })

    it('should list all fields for post type', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/post-types/${postTypeId}/fields`)
        .expect(200)

      expect(Array.isArray(response.body.data)).toBe(true)
      expect(response.body.data.length).toBe(2)
    })

    it('should return fields in display order', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/post-types/${postTypeId}/fields`)
        .expect(200)

      expect(response.body.data[0].name).toBe('name')
      expect(response.body.data[1].name).toBe('price')
    })
  })

  describe('GET /api/post-types/:postTypeId/fields/:id', () => {
    let fieldId: string

    beforeEach(async () => {
      const fieldResponse = await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'price',
          label: 'Price',
          fieldType: 'currency'
        })
      fieldId = fieldResponse.body.data.id
    })

    it('should get field by ID', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/post-types/${postTypeId}/fields/${fieldId}`)
        .expect(200)

      expect(response.body.data.id).toBe(fieldId)
      expect(response.body.data.name).toBe('price')
    })

    it('should return 404 for field from different post type', async () => {
      // Create another post type
      const postType2Response = await request(app.getHttpServer())
        .post('/api/v1/post-types')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Event',
          slug: 'event',
          description: 'Events',
          icon: 'calendar',
          singularLabel: 'Event',
          pluralLabel: 'Events'
        })

      await request(app.getHttpServer())
        .get(`/api/v1/post-types/${postType2Response.body.data.id}/fields/${fieldId}`)
        .expect(404)
    })
  })

  describe('PATCH /api/post-types/:postTypeId/fields/:id', () => {
    let fieldId: string

    beforeEach(async () => {
      const fieldResponse = await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'price',
          label: 'Price',
          fieldType: 'currency',
          isRequired: false
        })
      fieldId = fieldResponse.body.data.id
    })

    it('should update field with admin token', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/api/v1/post-types/${postTypeId}/fields/${fieldId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          label: 'Product Price',
          isRequired: true,
          validationRules: { min: 0, max: 10000 }
        })
        .expect(200)

      expect(response.body.data.label).toBe('Product Price')
      expect(response.body.data.isRequired).toBe(true)
    })

    it('should fail without authentication', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/post-types/${postTypeId}/fields/${fieldId}`)
        .send({ label: 'Updated' })
        .expect(401)
    })

    it('should prevent updating field name', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/api/v1/post-types/${postTypeId}/fields/${fieldId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'new_name' })
        .expect(200)

      expect(response.body.data.name).toBe('price')
    })

    it('should prevent updating field type', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/api/v1/post-types/${postTypeId}/fields/${fieldId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ fieldType: 'text' })
        .expect(200)

      expect(response.body.data.fieldType).toBe('currency')
    })
  })

  describe('POST /api/post-types/:postTypeId/fields/reorder', () => {
    let field1Id: string
    let field2Id: string
    let field3Id: string

    beforeEach(async () => {
      const f1 = await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'field1',
          label: 'Field 1',
          fieldType: 'text',
          displayOrder: 1
        })
      field1Id = f1.body.data.id

      const f2 = await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'field2',
          label: 'Field 2',
          fieldType: 'text',
          displayOrder: 2
        })
      field2Id = f2.body.data.id

      const f3 = await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'field3',
          label: 'Field 3',
          fieldType: 'text',
          displayOrder: 3
        })
      field3Id = f3.body.data.id
    })

    it('should reorder fields', async () => {
      const response = await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields/reorder`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          fieldOrders: [
            { id: field3Id, displayOrder: 1 },
            { id: field1Id, displayOrder: 2 },
            { id: field2Id, displayOrder: 3 }
          ]
        })
        .expect(200)

      expect(Array.isArray(response.body.data)).toBe(true)
      expect(response.body.data[0].id).toBe(field3Id)
      expect(response.body.data[1].id).toBe(field1Id)
      expect(response.body.data[2].id).toBe(field2Id)
    })

    it('should fail with duplicate display orders', async () => {
      await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields/reorder`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          fieldOrders: [
            { id: field1Id, displayOrder: 1 },
            { id: field2Id, displayOrder: 1 }
          ]
        })
        .expect(400)
    })
  })

  describe('DELETE /api/post-types/:postTypeId/fields/:id', () => {
    let fieldId: string

    beforeEach(async () => {
      const fieldResponse = await request(app.getHttpServer())
        .post(`/api/v1/post-types/${postTypeId}/fields`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'price',
          label: 'Price',
          fieldType: 'currency'
        })
      fieldId = fieldResponse.body.data.id
    })

    it('should soft delete field with admin token', async () => {
      await request(app.getHttpServer())
        .delete(`/api/v1/post-types/${postTypeId}/fields/${fieldId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(204)

      await request(app.getHttpServer())
        .get(`/api/v1/post-types/${postTypeId}/fields/${fieldId}`)
        .expect(404)
    })

    it('should fail without authentication', async () => {
      await request(app.getHttpServer())
        .delete(`/api/v1/post-types/${postTypeId}/fields/${fieldId}`)
        .expect(401)
    })
  })
})
