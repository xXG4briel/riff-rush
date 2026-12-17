// Opens a .zip in the browser, so a chart downloaded from the community can be dropped
// without unpacking it first. Only what such downloads use is read: stored and deflated
// entries. Inflating uses the browser's own DecompressionStream, so no library is needed.
import { tr } from '../i18n';

export interface ZipEntry {
  /** Path inside the zip, with `/` separators. */
  path: string;
  file: Blob;
}

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
/** Guards against zip bombs: a song folder is far smaller than this. */
const MAX_ENTRY_BYTES = 300 * 1024 ** 2;
const MAX_TOTAL_BYTES = 600 * 1024 ** 2;

const broken = () => new Error(tr('the zip file is damaged.', 'o arquivo zip está danificado.'));

/** Inflates raw deflate data, giving up as soon as the output passes `limit`. */
async function inflate(data: Uint8Array<ArrayBuffer>, limit: number): Promise<Blob> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  // The stream's chunks always sit on ordinary ArrayBuffers, never shared ones.
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error(tr('the zip file is too large.', 'o arquivo zip é grande demais.'));
    }
    parts.push(value as Uint8Array<ArrayBuffer>);
  }
  return new Blob(parts);
}

/** Lists and unpacks every file in a zip. Folders, and the extra folder macOS adds, are skipped. */
export async function readZip(zip: Blob): Promise<ZipEntry[]> {
  const bytes = new Uint8Array(await zip.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => (at + 2 <= bytes.length ? view.getUint16(at, true) : 0);
  const u32 = (at: number) => (at + 4 <= bytes.length ? view.getUint32(at, true) : 0);

  // The directory's end record sits at the very end, before an optional comment of up to 64 KiB.
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at--) {
    if (u32(at) === END_OF_DIRECTORY) {
      end = at;
      break;
    }
  }
  if (end < 0) throw new Error(tr('this is not a zip file.', 'este não é um arquivo zip.'));
  const count = u16(end + 10);
  let at = u32(end + 16);
  if (count === 0xffff || at === 0xffffffff) throw new Error(tr('this zip format is not supported.', 'este formato de zip não é suportado.'));

  const names = new TextDecoder();
  const entries: ZipEntry[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (u32(at) !== DIRECTORY_ENTRY) throw broken();
    const flags = u16(at + 8);
    const method = u16(at + 10);
    const packedSize = u32(at + 20);
    const size = u32(at + 24);
    const nameLength = u16(at + 28);
    const local = u32(at + 42);
    const path = names.decode(bytes.subarray(at + 46, at + 46 + nameLength)).replace(/\\/g, '/');
    at += 46 + nameLength + u16(at + 30) + u16(at + 32);

    if (path.endsWith('/') || path.startsWith('__MACOSX/')) continue;
    if (flags & 1) throw new Error(tr('password-protected zip files are not supported.', 'arquivos zip com senha não são suportados.'));
    if (packedSize === 0xffffffff || size === 0xffffffff || local === 0xffffffff) throw new Error(tr('this zip format is not supported.', 'este formato de zip não é suportado.'));
    if (u32(local) !== LOCAL_HEADER) throw broken();
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    if (start + packedSize > bytes.length) throw broken();
    const data = bytes.subarray(start, start + packedSize);

    const limit = Math.min(MAX_ENTRY_BYTES, MAX_TOTAL_BYTES - total);
    let file: Blob;
    if (method === 0) {
      if (data.length > limit) throw new Error(tr('the zip file is too large.', 'o arquivo zip é grande demais.'));
      file = new Blob([data]);
    } else if (method === 8) {
      file = await inflate(data, limit);
    } else {
      throw new Error(tr('this zip format is not supported.', 'este formato de zip não é suportado.'));
    }
    total += file.size;
    entries.push({ path, file });
  }
  return entries;
}
