/** Collect a body, stopping as soon as it passes `maxBytes`. Returns undefined when it does. */
const readCapped = async (body: AsyncIterable<Uint8Array>, maxBytes: number): Promise<Uint8Array | undefined> => {
  const chunks: Uint8Array[] = []
  const progress = { size: 0 }
  for await (const chunk of body) {
    progress.size += chunk.byteLength
    // Leaving the loop closes the stream, so the rest is never downloaded.
    if (progress.size > maxBytes) return undefined
    chunks.push(chunk)
  }
  return new Uint8Array(Buffer.concat(chunks))
}

export { readCapped }
