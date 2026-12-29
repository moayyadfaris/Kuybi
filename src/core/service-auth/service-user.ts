/** Who a request comes from, as Kuybi's access token says; a service has no users table */
export interface ServiceUser {
  id: string
  email: string
  /** Names of the roles in force when the token was issued */
  roles: string[]
}
