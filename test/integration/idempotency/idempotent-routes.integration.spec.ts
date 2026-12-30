/**
 * Every route with @Idempotent() saves its work once per key, also when something fails
 * between saving the work and storing the outcome: the client gets a 500 and repeats, or
 * the process dies and the repeat takes the key over.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { AttachmentsModule } from '@modules/attachments/attachments.module'
import { S3Service } from '@modules/attachments/services/s3.service'
import { CategoriesModule } from '@modules/categories/categories.module'
import { FieldDefinition } from '@modules/post-types/entities/field-definition.entity'
import { PostType } from '@modules/post-types/entities/post-type.entity'
import { FieldType } from '@modules/post-types/enums/field-type.enum'
import { PostTypesModule } from '@modules/post-types/post-types.module'
import { StoriesModule } from '@modules/stories/stories.module'
import { TagsModule } from '@modules/tags/tags.module'

import { BaseRepository } from '@core/database/repositories/base.repository'
import { IdempotencyService } from '@core/idempotency/idempotency.service'

import { FakeStorage } from '../../helpers/fake-storage'
import { Actor, createHttpTestApp, HttpTestApp } from '../../helpers/http-test-app'
import { resetDatabase } from '../../helpers/reset-database'

const TABLES = [
  'idempotency_keys',
  'outbox_messages',
  'post_content',
  'field_definitions',
  'post_types',
  'story_tags',
  'story_versions',
  'stories',
  'attachments',
  'tags',
  'sessions',
  'user_roles',
  'role_permissions',
  'users',
  'roles',
  'permissions'
]
// 1x1 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
)

type Route = {
  path: string
  table: string
  /** A JSON body, or files with these fields */
  body?: object
  files?: { field: string; count: number }
  fields?: Record<string, string>
  /** The ids of what was created */
  ids: (data: any) => unknown[]
}

const ROUTES: Record<string, Route> = {
  'StoriesController.create': {
    path: '/api/v1/stories',
    table: 'stories',
    body: { title: 'Once', type: 'REPORT', status: 'DRAFT', priority: 'NORMAL', tags: ['new'] },
    ids: story => [story.id]
  },
  'ContentController.create': {
    path: '/api/v1/content/news',
    table: 'post_content',
    // A unique value: checking it again would find the entry of the first attempt
    body: { title: 'Once', field_data: { code: 'A1' } },
    ids: entry => [entry.id]
  },
  'AttachmentsController.upload': {
    path: '/api/v1/attachments',
    table: 'attachments',
    files: { field: 'file', count: 1 },
    ids: ({ attachment }) => [attachment.id]
  },
  'AttachmentsController.upload (async)': {
    path: '/api/v1/attachments',
    table: 'attachments',
    files: { field: 'file', count: 1 },
    fields: { async: 'true' },
    ids: ({ attachment }) => [attachment.id]
  },
  'AttachmentsController.bulkUpload': {
    path: '/api/v1/attachments/bulk',
    table: 'attachments',
    files: { field: 'files', count: 4 },
    ids: ({ attachments }) => attachments.map((item: any) => item.attachment?.id)
  },
  'AttachmentsController.initiateUpload': {
    path: '/api/v1/attachments/uploads',
    table: 'attachments',
    body: { originalName: 'a.png', mimeType: 'image/png', size: PNG.length },
    ids: ({ attachmentId, upload }) => (upload.url ? [attachmentId] : [])
  }
}
/** Tested in test/service: they belong to the other edition */
const SERVICE_ROUTES = ['NotesController.create']

describe('Idempotent routes', () => {
  let t: HttpTestApp
  let storage: FakeStorage
  let admin: Actor

  const send = ({ path, body, files, fields = {} }: Route) => {
    const request = t.http().post(path).set(admin.auth).set('Idempotency-Key', 'key')
    if (!files) return request.send(body)
    // Without this, the second upload would find the first by its checksum
    for (const [name, value] of Object.entries({ allowDuplicates: 'true', ...fields })) {
      request.field(name, value)
    }
    for (let i = 0; i < files.count; i++) request.attach(files.field, PNG, `${i}.png`)
    return request
  }
  const saved = async (table: string): Promise<unknown[]> =>
    (await t.dataSource.query(`SELECT id FROM "${table}"`)).map((row: { id: unknown }) => row.id)
  const abandonKey = () =>
    t.dataSource.query(`UPDATE idempotency_keys SET "lockedAt" = now() - interval '2 minutes'`)

  beforeAll(async () => {
    t = await createHttpTestApp(
      [StoriesModule, PostTypesModule, AttachmentsModule, TagsModule, CategoriesModule],
      { resetTables: TABLES }
    )
    admin = await t.signUp('admin@idempotent-routes.test', 'admin')
  })

  beforeEach(async () => {
    jest.restoreAllMocks()
    storage = new FakeStorage()
    storage.install(t.app.get(S3Service))
    await t.dataSource.query(
      'DELETE FROM idempotency_keys; DELETE FROM outbox_messages; DELETE FROM post_content; DELETE FROM field_definitions; DELETE FROM post_types; DELETE FROM story_tags; DELETE FROM story_versions; DELETE FROM stories; DELETE FROM attachments'
    )
    const news = await t.dataSource.getRepository(PostType).save({
      name: 'news',
      slug: 'news',
      singularLabel: 'News',
      pluralLabel: 'News',
      isActive: true
    } as PostType)
    await t.dataSource.getRepository(FieldDefinition).save({
      postTypeId: news.id,
      name: 'code',
      label: 'Code',
      fieldType: FieldType.TEXT,
      isUnique: true
    } as FieldDefinition)
    await t.cache.reset?.()
  })

  afterAll(async () => {
    jest.restoreAllMocks()
    await resetDatabase(t.dataSource, TABLES)
    await t.close()
  })

  it('are all tested here', () => {
    const src = join(__dirname, '../../../src')
    const routes = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter(file => file.endsWith('.controller.ts'))
      .flatMap(file => {
        const source = readFileSync(join(src, file), 'utf8')
        const controller = /export class (\w+)/.exec(source)?.[1]
        return source
          .split('@Idempotent()')
          .slice(1)
          .map(rest => `${controller}.${/\n {2}(?:async )?(\w+)\(/.exec(rest)?.[1]}`)
      })
    const tested = [...Object.keys(ROUTES).map(name => name.split(' ')[0]), ...SERVICE_ROUTES]
    expect(routes.sort()).toEqual([...new Set(tested)].sort())
  })

  describe.each(Object.entries(ROUTES))('%s', (name, route) => {
    it('finds its work when the process died before storing the outcome', async () => {
      jest.spyOn(t.app.get(IdempotencyService), 'complete').mockRejectedValue(new Error('gone'))
      const first = route.ids((await send(route).expect(201)).body.data)
      await abandonKey()

      const repeat = route.ids((await send(route).expect(201)).body.data)
      expect(repeat).toEqual(first)
      expect((await saved(route.table)).sort()).toEqual([...first].sort())
    })

    // A bulk upload answers for each file, so one failure is no 500
    if (name === 'AttachmentsController.bulkUpload') return

    it('finds its work, at once, after a 500 that came after the commit', async () => {
      const transaction = BaseRepository.prototype.transaction
      jest.spyOn(BaseRepository.prototype, 'transaction').mockImplementationOnce(async function (
        this: BaseRepository<object>,
        ...args
      ) {
        await transaction.apply(this, args)
        throw new Error('connection lost')
      } as typeof transaction)
      await send(route).expect(500)
      expect(await saved(route.table)).toHaveLength(1)

      const repeat = await send(route).expect(201)
      expect(route.ids(repeat.body.data)).toEqual(await saved(route.table))
      // From now on the stored answer is replayed
      const replayed = await send(route).expect(201)
      expect(replayed.headers['idempotent-replayed']).toBe('true')
      expect(replayed.body.data).toEqual(repeat.body.data)
    })
  })

  it('continues a bulk upload with the files that are missing', async () => {
    const route = ROUTES['AttachmentsController.bulkUpload']
    jest.spyOn(t.app.get(IdempotencyService), 'complete').mockRejectedValue(new Error('gone'))
    const upload = jest.spyOn(t.app.get(S3Service), 'upload')
    upload.mockRejectedValueOnce(new Error('S3 is down'))
    const first = route.ids((await send(route).expect(201)).body.data)
    expect(first.filter(Boolean)).toHaveLength(3)

    await abandonKey()
    const repeat = route.ids((await send(route).expect(201)).body.data)
    expect(repeat.filter(Boolean)).toHaveLength(4)
    expect(repeat).toEqual(expect.arrayContaining(first.filter(Boolean)))
    expect(await saved('attachments')).toHaveLength(4)
  })
})
