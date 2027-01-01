import { Action } from '@core/authorization'
import { RolePermissions, ServicePermissions } from '@core/service-auth'

/** What permissions are about in this service */
export enum Subject {
  Note = 'Note'
}

const OWN = { userId: '${userId}' }

/**
 * What each role may do in this service. Kuybi decides who has a role; a role that is not
 * listed may do nothing here, and super-admin may do everything.
 */
export const permissions: RolePermissions<Subject> = {
  user: [
    { action: Action.Create, subject: Subject.Note },
    { action: Action.Read, subject: Subject.Note, conditions: OWN },
    { action: Action.Update, subject: Subject.Note, conditions: OWN },
    { action: Action.Delete, subject: Subject.Note, conditions: OWN }
  ],
  admin: [{ action: Action.Manage, subject: Subject.Note }]
}

/**
 * What other services may do on routes with @ServiceRoute, by their name in Kuybi. One that is
 * not listed may do nothing: `orders: [{ action: Action.Create, subject: Subject.Note }]`
 */
export const servicePermissions: ServicePermissions<Subject> = {}
