# Security Validation Layer

Comprehensive input sanitization and validation following NestJS best practices.

> **Current status (verified October 2026)**
>
> - **Applied globally:** only `ValidationPipe` (`whitelist: true`, `transform: true`) in
>   `src/main.ts`. Unknown properties are stripped and DTO types are enforced.
> - **Applied to uploads:** `FileValidationService` content verification and size limits
>   (see [File Upload Validation](#5-file-upload-validation)).
> - **Available but not applied anywhere:** `SanitizationPipe`, `HtmlSanitizationPipe`,
>   `PayloadSizePipe` and the `@Sanitize*` / `@Trim` / `@RemoveScripts` decorators. They are
>   used only by `src/shared/dto/example-secure.dto.ts`. The sections below describe how to
>   adopt them.
> - **Rich text** (WYSIWYG fields, story `details`) is sanitized by the services that store
>   it, with `src/shared/utils/html-sanitize.util.ts`. Every other text field is stored as
>   submitted and must be escaped by the client that renders it.

## Architecture

```
src/shared/
├── decorators/
│   └── sanitization.decorator.ts  # Custom class-validator decorators
└── pipes/
    └── sanitization.pipe.ts        # Sanitization pipes (opt-in, not applied)
src/modules/attachments/services/
└── file-validation.service.ts      # Upload validation (applied)
```

## Features

Items marked _opt-in_ are implemented but not applied to any route (see status above).

- ✅ **No class-transformer dependency** for sanitization (using class-validator only)
- ✅ **XSS Prevention** with DOMPurify integration (_opt-in_)
- ✅ **SQL Injection Protection** (basic layer, _opt-in_; queries are parameterized)
- ✅ **File Upload Validation** with magic number verification (applied)
- ✅ **Payload Size Limits** (_opt-in_ pipe; uploads limited by multer)
- ✅ **Custom Validators** using class-validator's `registerDecorator`

## Usage Examples

### 1. Sanitization Decorators

```typescript
import { IsString, IsEmail, MaxLength } from 'class-validator'
import {
  SanitizeHtml,
  Trim,
  SanitizeEmail,
  AlphanumericOnly,
  SanitizeFilename
} from '@shared/decorators'

export class CreateStoryDto {
  @Trim()
  @SanitizeHtml({
    allowedTags: ['p', 'strong', 'em', 'a'],
    allowedAttributes: { a: ['href', 'title'] }
  })
  @IsString()
  @MaxLength(50000)
  content: string

  @Trim()
  @SanitizeHtml({ stripTags: true }) // Remove all HTML
  @IsString()
  @MaxLength(200)
  excerpt: string

  @Trim()
  @AlphanumericOnly('-_') // Allow only alphanumeric, hyphens, underscores
  @IsString()
  @MaxLength(100)
  slug: string
}

export class CreateUserDto {
  @Trim()
  @SanitizeEmail() // Lowercase + trim
  @IsEmail()
  email: string

  @Trim()
  @IsString()
  @MaxLength(100)
  name: string
}

export class UploadFileDto {
  @SanitizeFilename() // Prevent directory traversal
  @IsString()
  filename: string
}
```

### 2. Global Sanitization Pipe

Apply to all routes:

```typescript
// src/main.ts
import { ValidationPipe } from '@nestjs/common'
import { SanitizationPipe } from '@shared/pipes'

app.useGlobalPipes(
  new SanitizationPipe(), // Sanitize first
  new ValidationPipe({
    whitelist: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true }
  })
)
```

### 3. HTML Sanitization Pipe

For specific endpoints accepting rich text:

```typescript
import { HtmlSanitizationPipe } from '@shared/pipes'

@Post('stories')
@UsePipes(new HtmlSanitizationPipe())
async createStory(@Body() dto: CreateStoryDto) {
  return this.storiesService.create(dto)
}
```

### 4. Payload Size Limits

```typescript
import { PayloadSizePipe } from '@shared/pipes'

@Post('upload')
@UsePipes(new PayloadSizePipe(5 * 1024 * 1024)) // 5MB limit
async uploadData(@Body() data: any) {
  return this.service.process(data)
}
```

### 5. File Upload Validation

Uploads are validated by `FileValidationService`
(`src/modules/attachments/services/file-validation.service.ts`), called from
`AttachmentService` for single and bulk uploads. It does not trust the client:

- **Content-verified type** - the real type is detected from the file's magic number
  (`file-type`) and must match the declared type; the verified type is what gets stored
  as the S3 `Content-Type`.
- **Text formats** (`text/plain`, `text/csv`, `application/json`) have no magic number and
  must be valid UTF-8 without NUL bytes or a binary signature.
- **Office files** - legacy `.doc/.xls/.ppt` (OLE container) and `.docx/.xlsx/.pptx`
  (ZIP container) are matched to their declared types.
- **No active content** - `image/svg+xml` and `application/xml` are not accepted, since
  both can carry script that runs when the file is opened in a browser.
- **Size limits** - multer rejects anything over `MAX_UPLOAD_BYTES` (100 MB) while
  streaming (HTTP 413); per-category limits (images 5 MB, documents 10 MB, archives
  50 MB, videos 100 MB) are checked afterwards.
- **Filenames** - path traversal, NUL bytes, over-long names and dangerous extensions
  (`.exe`, `.sh`, ...) are rejected.

New upload endpoints must go through `FileValidationService.validateFile()` and use
`verifiedMimeType` for storage.

## Available Sanitization Decorators

| Decorator                   | Purpose                                   | Example                                 |
| --------------------------- | ----------------------------------------- | --------------------------------------- |
| `@SanitizeHtml(options?)`   | XSS prevention with DOMPurify             | `@SanitizeHtml({ allowedTags: ['p'] })` |
| `@Trim()`                   | Remove whitespace                         | `@Trim()`                               |
| `@ToLowerCase()`            | Convert to lowercase                      | `@ToLowerCase()`                        |
| `@ToUpperCase()`            | Convert to uppercase                      | `@ToUpperCase()`                        |
| `@SanitizeSql()`            | Basic SQL injection prevention            | `@SanitizeSql()`                        |
| `@AlphanumericOnly(chars?)` | Allow only alphanumeric + specified chars | `@AlphanumericOnly('-_.')`              |
| `@SanitizeEmail()`          | Normalize email (lowercase + trim)        | `@SanitizeEmail()`                      |
| `@SanitizeUrl(protocols?)`  | Validate URL protocols                    | `@SanitizeUrl(['https'])`               |
| `@RemoveScripts()`          | Remove script tags & event handlers       | `@RemoveScripts()`                      |
| `@SanitizeFilename()`       | Prevent directory traversal               | `@SanitizeFilename()`                   |

## How It Works

### Class Validator Integration

The decorators use `class-validator`'s `registerDecorator` API to:

1. **Run during validation** (not transformation)
2. **Mutate the object property** with sanitized value
3. **Always return true** (they sanitize, not validate)
4. **Work with existing validators** (`@IsString()`, `@IsEmail()`, etc.)

### Execution Order

```typescript
export class CreateDto {
  @Trim() // 1. Trim whitespace
  @SanitizeHtml() // 2. Sanitize HTML
  @IsString() // 3. Validate it's a string
  @MaxLength(1000) // 4. Validate length
  content: string
}
```

Decorators execute **bottom to top**, so place sanitization decorators **above** validation decorators.

## Security Best Practices

1. **Defense in Depth**
   - Sanitization decorators are ONE layer
   - Always use parameterized queries (TypeORM does this)
   - Validate file types via magic numbers, not just extensions
   - Implement rate limiting and request size limits

2. **HTML Sanitization**
   - Use `@SanitizeHtml()` for user-generated content
   - Configure `allowedTags` based on your needs
   - Consider `stripTags: true` for plain text fields

3. **File Upload Security**
   - Always use `requireMagicNumberMatch: true` (verifies file content)
   - Set appropriate `maxSize` limits
   - Whitelist `allowedMimeTypes` and `allowedExtensions`
   - Store uploaded files outside web root

4. **SQL Injection**
   - `@SanitizeSql()` is a basic layer
   - TypeORM's parameterized queries are your main defense
   - Never concatenate user input into raw SQL

## Performance

- **Minimal overhead**: Decorators run during validation (already in the pipeline)
- **DOMPurify**: Fast and battle-tested XSS prevention
- **Caching**: Validator constraints are cached by class-validator

## Testing

```typescript
import { validate } from 'class-validator'
import { plainToClass } from 'class-transformer'

describe('Sanitization Decorators', () => {
  it('should sanitize HTML content', async () => {
    const dto = plainToClass(CreateStoryDto, {
      content: '<script>alert("XSS")</script><p>Safe content</p>'
    })

    await validate(dto)

    expect(dto.content).toBe('<p>Safe content</p>')
  })

  it('should trim whitespace', async () => {
    const dto = plainToClass(CreateUserDto, {
      email: '  test@example.com  '
    })

    await validate(dto)

    expect(dto.email).toBe('test@example.com')
  })
})
```

## Migration from Existing DTOs

### Before (no sanitization):

```typescript
export class CreateStoryDto {
  @IsString()
  @MaxLength(50000)
  content: string
}
```

### After (with sanitization):

```typescript
export class CreateStoryDto {
  @Trim()
  @SanitizeHtml({
    allowedTags: ['p', 'strong', 'em', 'a', 'ul', 'ol', 'li']
  })
  @IsString()
  @MaxLength(50000)
  content: string
}
```

**Note**: Sanitization decorators are opt-in. Add them gradually to DTOs that handle user input.

## Dependencies

- `class-validator` - Validation framework (already in NestJS)
- `isomorphic-dompurify` - HTML sanitization
- `file-type` - MIME type detection via magic numbers
- `ajv` + `ajv-formats` - JSON schema validation (optional)

**No dependency on `class-transformer`** for sanitization logic (only where NestJS requires it).
