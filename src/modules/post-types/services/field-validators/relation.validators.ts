import { FieldDefinition } from '../../entities/field-definition.entity'

import { FieldValidationError } from './types'

export function validateRelation(
  fieldDef: FieldDefinition,
  value: unknown
): FieldValidationError[] {
  const errors: FieldValidationError[] = []

  const options = fieldDef.fieldOptions || {}

  if (options.multiple) {
    if (!Array.isArray(value)) {
      errors.push({
        fieldName: fieldDef.name,
        fieldType: fieldDef.fieldType,
        errorCode: 'INVALID_TYPE',
        message: `Field '${fieldDef.label}' must be an array of UUIDs`,
        value
      })
      return errors
    }

    // Validate each UUID
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    value.forEach(id => {
      if (typeof id !== 'string' || !uuidRegex.test(id)) {
        errors.push({
          fieldName: fieldDef.name,
          fieldType: fieldDef.fieldType,
          errorCode: 'INVALID_UUID',
          message: `Field '${fieldDef.label}' contains invalid UUID: ${id}`,
          value: id
        })
      }
    })
  } else {
    if (typeof value !== 'string') {
      errors.push({
        fieldName: fieldDef.name,
        fieldType: fieldDef.fieldType,
        errorCode: 'INVALID_TYPE',
        message: `Field '${fieldDef.label}' must be a UUID string`,
        value
      })
      return errors
    }

    // Validate UUID format
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (!uuidRegex.test(value)) {
      errors.push({
        fieldName: fieldDef.name,
        fieldType: fieldDef.fieldType,
        errorCode: 'INVALID_UUID',
        message: `Field '${fieldDef.label}' must be a valid UUID`,
        value
      })
    }
  }

  return errors
}

export function validateUser(fieldDef: FieldDefinition, value: unknown): FieldValidationError[] {
  // Same as relation - validates UUIDs
  return validateRelation(fieldDef, value)
}

export function validateTaxonomy(
  fieldDef: FieldDefinition,
  value: unknown
): FieldValidationError[] {
  const { taxonomy, multiple } = fieldDef.fieldOptions || {}
  // Categories have UUIDs, like other relations
  if (taxonomy !== 'tags') return validateRelation(fieldDef, value)

  const error = (errorCode: string, message: string, wrong: unknown): FieldValidationError => ({
    fieldName: fieldDef.name,
    fieldType: fieldDef.fieldType,
    errorCode,
    message: `Field '${fieldDef.label}' ${message}`,
    value: wrong
  })
  if (multiple && !Array.isArray(value)) {
    return [error('INVALID_TYPE', 'must be an array of tag ids', value)]
  }
  return (multiple ? (value as unknown[]) : [value])
    .filter(id => !Number.isSafeInteger(id) || (id as number) < 1)
    .map(id => error('INVALID_TAG_ID', 'must hold the numeric id of a tag', id))
}
