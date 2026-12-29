import { Note } from '@service/modules/notes/entities/note.entity'

import { BASE_ENTITIES } from '@core/database/base-entities'

/** Every table of the service. Its own database: never point it at Kuybi's. */
export const ENTITIES = [...BASE_ENTITIES, Note]
