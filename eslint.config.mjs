// @ts-check
import eslint from '@eslint/js'
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript'
import importX from 'eslint-plugin-import-x'
import prettierRecommended from 'eslint-plugin-prettier/recommended'
import simpleImportSort from 'eslint-plugin-simple-import-sort'
import unusedImports from 'eslint-plugin-unused-imports'
import globals from 'globals'
import tseslint from 'typescript-eslint'

import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/** Shared: a later block's no-restricted-syntax replaces earlier ones instead of merging */
const NO_ANY_CAST = {
  selector: 'TSAsExpression > TSAnyKeyword',
  message: 'Do not cast to `any`; use a precise type or `as unknown as T`.'
}

/** Error codes are part of the API: one catalogue (ErrorCode), no ad-hoc strings */
const ERROR_CODE_LITERAL = {
  selector:
    "NewExpression[callee.name=/Exception$/] Property[key.name='code'][value.type='Literal']",
  message: "Use a code from ErrorCode ('@shared/errors'); add it there if it is new."
}

/** Every src block's no-restricted-syntax starts with these */
const SRC_SELECTORS = [NO_ANY_CAST, ERROR_CODE_LITERAL]

/** Data access rule (see the feature-module block below) */
const DATA_ACCESS_SELECTORS = [
  {
    selector:
      'Decorator > CallExpression[callee.name=/^Inject(Repository|DataSource|EntityManager)$/]',
    message:
      "Use the owning module's repository (writes through it invalidate its caches), not a TypeORM repository, DataSource or EntityManager."
  },
  {
    selector:
      'TSParameterProperty TSTypeReference > Identifier[name=/^(DataSource|EntityManager)$/]',
    message:
      'Do not inject a DataSource or EntityManager; run transactions with <repository>.transaction(work).'
  }
]

/** Controllers return the payload; TransformInterceptor adds the envelope */
const SELF_WRAPPED_RESPONSE = {
  // TransformInterceptor wraps every response in { success, data }; a handler
  // that adds its own produced { success, data: { success, data } }
  selector:
    "MethodDefinition > FunctionExpression > BlockStatement > ReturnStatement > ObjectExpression > Property[key.name='success']",
  message: 'Return the payload only: TransformInterceptor adds { success, data } to every response.'
}

/** Empty if there is none: a project made by create:service uses this file unchanged */
const foldersIn = path => {
  const folder = join(import.meta.dirname, path)
  if (!existsSync(folder)) return []
  return readdirSync(folder, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
}

const MODULES = foldersIn('src/modules')
const SERVICE_MODULES = foldersIn('src/service/modules')

/** Everything both editions are built on (docs/adr/0014) */
const BASE = ['shared', 'core', 'infrastructure']
/** Everything in src that is neither the base nor Kuybi Service */
const KUYBI = readdirSync(join(import.meta.dirname, 'src'))
  .filter(name => ![...BASE, 'service'].includes(name))
  .map(name => `./src/${name}`)

/** A feature module reaches another one only through its public entry points */
const moduleZones = (root, names) =>
  names.map(name => ({
    target: `${root}/${name}`,
    from: root,
    except: [
      `./${name}`,
      ...names.flatMap(other => [`./${other}/index.ts`, `./${other}/entities/index.ts`])
    ],
    message:
      'Import other modules only through their public API: <modules>/<name> or <modules>/<name>/entities.'
  }))

const BCRYPT_IMPORT = {
  name: 'bcrypt',
  message: "Use PasswordHasher (or hashTokenSecret/verifyTokenSecret) from '@core/security'."
}

export default tseslint.config(
  {
    // templates belong to the projects made from them, which lint them
    ignores: ['dist/**', 'templates/**', 'coverage/**', 'node_modules/**', 'eslint.config.mjs']
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  prettierRecommended,
  {
    // Plain Node.js (CommonJS) tooling scripts
    files: ['scripts/**/*.js'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { ...globals.node }
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      'no-console': 'off'
    }
  },
  {
    files: ['**/*.ts'],
    languageOptions: {
      parserOptions: {
        project: 'tsconfig.eslint.json',
        tsconfigRootDir: import.meta.dirname
      },
      globals: {
        ...globals.node,
        ...globals.jest
      }
    },
    plugins: {
      'simple-import-sort': simpleImportSort,
      'unused-imports': unusedImports,
      'import-x': importX
    },
    rules: {
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': 'off', // Handled by unused-imports
      'unused-imports/no-unused-imports': 'error',
      'unused-imports/no-unused-vars': [
        'warn',
        {
          vars: 'all',
          varsIgnorePattern: '^_',
          args: 'after-used',
          argsIgnorePattern: '^_'
        }
      ],
      'simple-import-sort/imports': [
        'error',
        {
          groups: [
            // Packages
            ['^@nestjs', '^@?\\w'],
            // Internal modules
            ['^@modules(/.*|$)'],
            // Core and shared
            ['^@core(/.*|$)', '^@common(/.*|$)'],
            // Side effect imports
            ['^\\u0000'],
            // Parent imports. Put `..` last.
            ['^\\.\\.(?!/?$)', '^\\.\\./?$'],
            // Other relative imports. Put same-folder imports and `.` last.
            ['^\\./(?=.*/)(?!/?$)', '^\\.(?!/?$)', '^\\./?$']
          ]
        }
      ],
      'simple-import-sort/exports': 'error',
      'import-x/first': 'error',
      'import-x/newline-after-import': 'error',
      'import-x/no-duplicates': 'error',
      'prettier/prettier': 'error',
      'no-console': ['warn', { allow: ['warn', 'error'] }]
    }
  },
  {
    // Command-line entry points (dashboard, migration and seed scripts) and tests print
    // to the console by design; application code uses the Pino logger
    files: [
      'test/**/*.ts',
      'src/dashboard.ts',
      'src/database/scripts/**/*.ts',
      'src/core/database/run-migrations.ts',
      'src/modules/*/seeders/seed-*.ts'
    ],
    rules: {
      'no-console': 'off'
    }
  },
  {
    // `as any` silences the compiler and has hidden real bugs here (ignored soft-delete
    // filters, a broken log shipper). Use a precise type or `as unknown as T` instead.
    files: ['src/**/*.ts'],
    rules: {
      // src has no explicit `any` left (Oct 2026); keep it that way. Tests may use it.
      '@typescript-eslint/no-explicit-any': 'error',
      'no-restricted-properties': [
        'error',
        {
          property: 'withMetadata',
          message:
            "sharp's withMetadata() KEEPS the input's EXIF (GPS, camera serials). Output has none by default; use keepIccProfile() for colour, keepMetadata() only when metadata must survive."
        }
      ],
      'no-restricted-syntax': ['error', ...SRC_SELECTORS]
    }
  },
  {
    // Passwords are hashed and checked in one place, at the configured cost
    // (PasswordHasher); token secrets through hashTokenSecret/verifyTokenSecret
    files: ['src/**/*.ts'],
    ignores: ['src/core/security/**'],
    rules: {
      'no-restricted-imports': ['error', { paths: [BCRYPT_IMPORT] }]
    }
  },
  {
    // acl is a base module: feature modules depend on it, never the reverse. It
    // authorizes an AclPrincipal and string subjects instead of importing User or Story.
    // Entities are the exception: UserRole has a real foreign key to users, and the
    // relation must stay declared for the schema (entity graphs are not module deps).
    files: ['src/modules/acl/**/*.ts'],
    ignores: ['src/modules/acl/entities/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [BCRYPT_IMPORT],
          patterns: [
            {
              group: ['@modules/*', '!@modules/acl', '!@modules/acl/**'],
              message:
                'acl must not depend on feature modules; describe what it needs (see AclPrincipal) or invert the dependency.'
            }
          ]
        }
      ]
    }
  },
  {
    // Data access rule: inside feature modules only repositories (and seeders) touch
    // TypeORM. Services, jobs, guards and controllers go through the owning module's
    // repository, whose writes invalidate its caches (see BaseRepository). Transactions:
    // <repository>.transaction(work), never an injected DataSource or EntityManager.
    files: ['src/modules/**/*.ts', 'src/service/modules/**/*.ts'],
    ignores: [
      'src/{modules,service/modules}/*/repositories/**',
      'src/modules/*/database/**',
      'src/modules/*/seeders/**'
    ],
    rules: {
      'no-restricted-syntax': ['error', ...SRC_SELECTORS, ...DATA_ACCESS_SELECTORS]
    }
  },
  {
    // TransformInterceptor wraps every response in { success, data }; a handler that
    // adds its own produced { success, data: { success, data } }
    files: ['src/{modules,service/modules}/*/controllers/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...SRC_SELECTORS,
        ...DATA_ACCESS_SELECTORS,
        SELF_WRAPPED_RESPONSE
      ]
    }
  },
  {
    // Repositories cache only through BaseRepository.cached()/cacheSet(), which tag
    // entries so that every write through the repository invalidates them
    files: [
      'src/{modules,service/modules}/*/repositories/**/*.ts',
      'src/modules/*/database/**/*.ts'
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...SRC_SELECTORS,
        {
          selector:
            "CallExpression[callee.object.object.type='ThisExpression'][callee.object.property.name='cacheService'][callee.property.name=/^(set|setWithTags)$/]",
          message:
            'Cache with this.cached() / this.cacheSet(): only their tags are invalidated by writes through the repository.'
        },
        {
          selector:
            "CallExpression[callee.object.object.type='ThisExpression'][callee.object.property.name='cacheService'][callee.property.name='del']",
          message:
            'Invalidate by tag (invalidateCacheByEntityId, invalidateListCaches, invalidateCacheByTag): every repository entry is tagged.'
        }
      ]
    }
  },
  {
    // Architecture boundaries (application code only; tests may reach into internals).
    //   shared         -> nothing above it
    //   core, infra    -> shared (and each other), never an edition (Kuybi, src/service)
    //   service        -> shared, core, infra only; nothing depends on it
    //   modules/<m>    -> another module only via its public entry points:
    //                     @modules/<other> (index.ts) and @modules/<other>/entities
    // src/app.module.ts, src/worker.module.ts and src/database are the composition roots.
    files: ['src/**/*.ts'],
    settings: {
      'import-x/resolver-next': [createTypeScriptImportResolver({ project: 'tsconfig.json' })]
    },
    rules: {
      'import-x/no-restricted-paths': [
        'error',
        {
          zones: [
            {
              target: './src/shared',
              from: ['./src/core', './src/infrastructure', ...KUYBI],
              message: 'shared/ holds framework-free utilities and must not depend on other layers.'
            },
            {
              target: ['./src/core', './src/infrastructure'],
              from: KUYBI,
              message:
                'core/ and infrastructure/ must not depend on an edition or its features; invert the dependency (e.g. a domain event).'
            },
            {
              target: './src/service',
              from: KUYBI,
              message:
                'Kuybi Service is built only on the base (shared, core, infrastructure): it must work without Kuybi.'
            },
            {
              target: [...BASE.map(name => `./src/${name}`), ...KUYBI],
              from: './src/service',
              message: 'Nothing outside src/service may depend on Kuybi Service.'
            },
            ...moduleZones('./src/modules', MODULES),
            ...moduleZones('./src/service/modules', SERVICE_MODULES)
          ]
        }
      ]
    }
  }
)
