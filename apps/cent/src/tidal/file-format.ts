export const DEFAULT_CHUNK_SIZE = 1000;

export function appendChunks(
    entryName: string,
    startIndex: number,
    tail: unknown[],
    entries: unknown[],
    chunkSize = DEFAULT_CHUNK_SIZE,
) {
    const content = [...tail, ...entries];
    const chunks: { path: string; content: unknown[] | null }[] = [];
    for (let offset = 0; offset < content.length; offset += chunkSize) {
        chunks.push({
            path: `${entryName}-${startIndex + offset}.json`,
            content: content.slice(offset, offset + chunkSize),
        });
    }
    return chunks;
}

export function serializeStoreFile(content: unknown): string {
    return typeof content === "string"
        ? content
        : JSON.stringify(content, null, 2);
}
