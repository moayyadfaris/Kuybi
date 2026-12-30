# Old manual scripts

> [!WARNING]
> **Not maintained.** These shell scripts are from 2025. CI does not run them, and most cannot work
> any more: they sign in with an admin account that Kuybi no longer creates, use an expired token,
> or call a port that Kuybi does not use. Use the automated tests instead.

They call a running server and change its data: they reset passwords and create people and stories.
Never run them against a server that matters.

| Old scripts                                                                                       | Automated tests                                                                                                                    |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `quick-acl-test.sh`, `quick-test-acl.sh`, `run-acl-tests.sh`, `test-acl.sh`, `test-acl-guards.sh` | [`integration/acl/`](../integration/acl), [`authorization-audit`](../integration/security/authorization-audit.integration.spec.ts) |
| `test-audit-api.sh`, `test-audit-integration.sh`                                                  | [`integration/audit/`](../integration/audit)                                                                                       |
| `test-admin-password.sh`                                                                          | [`admin-users`](../integration/users/admin-users.integration.spec.ts)                                                              |
| `test-force-password-change.sh`, `test-password-security.sh`                                      | [`integration/auth/`](../integration/auth)                                                                                         |
| `test-story-creation.sh`                                                                          | [`integration/stories/`](../integration/stories)                                                                                   |

The automated tests cover the same areas, not every step of these scripts. To run or write tests, read [Tests](../README.md).
