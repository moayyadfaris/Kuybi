import { promises as fs } from 'fs'
import * as path from 'path'
import { Writable } from 'stream'

/**
 * The path pino loads in its worker thread. Taken from here, not written as a string, so the
 * service edition (which compiles only imported files) contains this file too.
 */
export const LOG_FILE_TRANSPORT = __filename

/** How often a writer checks whether its file was renamed by a rotation */
export const REOPEN_CHECK_MS = 250

const NEWLINE = 10

/**
 * Writes log lines to a file that other processes also write to and may rename at any time.
 *
 * - After a rename it opens a new file under the old name, so rotation never has to empty a
 *   file that is being written.
 * - It writes whole lines only. Pino may hand over a batch that ends inside a line, and
 *   another process's lines would land in the middle of it.
 */
export default async function logFileTransport(options: {
  destination: string
}): Promise<Writable> {
  const { destination } = options
  const open = async () => {
    await fs.mkdir(path.dirname(destination), { recursive: true })
    const handle = await fs.open(destination, 'a')
    return { handle, inode: (await handle.stat()).ino }
  }

  let file = await open()
  let nextCheck = 0
  let unfinished: Buffer = Buffer.alloc(0)
  let failing = false

  const reopenIfRenamed = async () => {
    if (Date.now() < nextCheck) return
    nextCheck = Date.now() + REOPEN_CHECK_MS
    const current = await fs.stat(destination).catch(() => null)
    if (current?.ino === file.inode) return
    const old = file.handle
    file = await open()
    await old.close()
  }

  const append = async (lines: Buffer) => {
    // A full disk or a lost folder must not stop the app: report it once, go on with the
    // next lines, and report again only after a write worked
    try {
      await reopenIfRenamed()
      let done = 0
      while (done < lines.length) {
        done += (await file.handle.write(lines, done)).bytesWritten
      }
      failing = false
    } catch (error) {
      if (!failing) {
        process.stderr.write(`Cannot write ${destination}: ${(error as Error).message}\n`)
      }
      failing = true
    }
  }

  const write = async (chunk: Buffer) => {
    const data = unfinished.length ? Buffer.concat([unfinished, chunk]) : chunk
    const end = data.lastIndexOf(NEWLINE) + 1
    unfinished = Buffer.from(data.subarray(end))
    if (end > 0) await append(data.subarray(0, end))
  }

  return new Writable({
    write(chunk: Buffer, _encoding, callback) {
      write(chunk).then(() => callback(), callback)
    },
    writev(chunks, callback) {
      write(Buffer.concat(chunks.map(({ chunk }) => chunk as Buffer))).then(
        () => callback(),
        callback
      )
    },
    final(callback) {
      const rest = unfinished.length ? append(unfinished) : Promise.resolve()
      rest.then(() => file.handle.close()).then(() => callback(), callback)
    }
  })
}
