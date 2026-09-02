const IV = new Uint32Array([
  0x6a09e667,
  0xbb67ae85,
  0x3c6ef372,
  0xa54ff53a,
  0x510e527f,
  0x9b05688c,
  0x1f83d9ab,
  0x5be0cd19,
]);

const PERMUTATION = new Uint8Array([2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8]);
const CHUNK_LENGTH = 1024;
const BLOCK_LENGTH = 64;
const CHUNK_START = 1;
const CHUNK_END = 2;
const PARENT = 4;
const ROOT = 8;

function rotateRight(value: number, count: number): number {
  return ((value >>> count) | (value << (32 - count))) >>> 0;
}

function mix(
  state: Uint32Array,
  a: number,
  b: number,
  c: number,
  d: number,
  x: number,
  y: number,
): void {
  state[a] = ((state[a] ?? 0) + (state[b] ?? 0) + x) >>> 0;
  state[d] = rotateRight((state[d] ?? 0) ^ (state[a] ?? 0), 16);
  state[c] = ((state[c] ?? 0) + (state[d] ?? 0)) >>> 0;
  state[b] = rotateRight((state[b] ?? 0) ^ (state[c] ?? 0), 12);
  state[a] = ((state[a] ?? 0) + (state[b] ?? 0) + y) >>> 0;
  state[d] = rotateRight((state[d] ?? 0) ^ (state[a] ?? 0), 8);
  state[c] = ((state[c] ?? 0) + (state[d] ?? 0)) >>> 0;
  state[b] = rotateRight((state[b] ?? 0) ^ (state[c] ?? 0), 7);
}

function round(state: Uint32Array, message: Uint32Array): void {
  mix(state, 0, 4, 8, 12, message[0] ?? 0, message[1] ?? 0);
  mix(state, 1, 5, 9, 13, message[2] ?? 0, message[3] ?? 0);
  mix(state, 2, 6, 10, 14, message[4] ?? 0, message[5] ?? 0);
  mix(state, 3, 7, 11, 15, message[6] ?? 0, message[7] ?? 0);
  mix(state, 0, 5, 10, 15, message[8] ?? 0, message[9] ?? 0);
  mix(state, 1, 6, 11, 12, message[10] ?? 0, message[11] ?? 0);
  mix(state, 2, 7, 8, 13, message[12] ?? 0, message[13] ?? 0);
  mix(state, 3, 4, 9, 14, message[14] ?? 0, message[15] ?? 0);
}

function permute(message: Uint32Array): Uint32Array {
  const result = new Uint32Array(16);
  for (let index = 0; index < result.length; index += 1) {
    result[index] = message[PERMUTATION[index] ?? 0] ?? 0;
  }
  return result;
}

function wordsFromBlock(block: Uint8Array): Uint32Array {
  const words = new Uint32Array(16);
  for (let index = 0; index < block.length; index += 1) {
    const word = Math.floor(index / 4);
    words[word] = ((words[word] ?? 0) | ((block[index] ?? 0) << ((index % 4) * 8))) >>> 0;
  }
  return words;
}

function compress(
  chainingValue: Uint32Array,
  blockWords: Uint32Array,
  counter: number,
  blockLength: number,
  flags: number,
): Uint32Array {
  const state = new Uint32Array(16);
  state.set(chainingValue, 0);
  state.set(IV.subarray(0, 4), 8);
  state[12] = counter >>> 0;
  state[13] = Math.floor(counter / 0x1_0000_0000) >>> 0;
  state[14] = blockLength >>> 0;
  state[15] = flags >>> 0;

  let message = blockWords;
  for (let index = 0; index < 7; index += 1) {
    round(state, message);
    if (index < 6) message = permute(message);
  }

  const output = new Uint32Array(16);
  for (let index = 0; index < 8; index += 1) {
    output[index] = ((state[index] ?? 0) ^ (state[index + 8] ?? 0)) >>> 0;
    output[index + 8] = ((state[index + 8] ?? 0) ^ (chainingValue[index] ?? 0)) >>> 0;
  }
  return output;
}

class Output {
  constructor(
    readonly inputChainingValue: Uint32Array,
    readonly blockWords: Uint32Array,
    readonly counter: number,
    readonly blockLength: number,
    readonly flags: number,
  ) {}

  chainingValue(): Uint32Array {
    return compress(
      this.inputChainingValue,
      this.blockWords,
      this.counter,
      this.blockLength,
      this.flags,
    ).slice(0, 8);
  }

  rootBytes(length: number): Uint8Array {
    const bytes = new Uint8Array(length);
    let written = 0;
    let outputCounter = 0;
    while (written < length) {
      const words = compress(
        this.inputChainingValue,
        this.blockWords,
        outputCounter,
        this.blockLength,
        this.flags | ROOT,
      );
      for (const word of words) {
        for (let byte = 0; byte < 4 && written < length; byte += 1) {
          bytes[written] = (word >>> (byte * 8)) & 0xff;
          written += 1;
        }
      }
      outputCounter += 1;
    }
    return bytes;
  }
}

class ChunkState {
  readonly #buffer = new Uint8Array(BLOCK_LENGTH);
  #bufferLength = 0;
  #blocksCompressed = 0;
  #chainingValue: Uint32Array;

  constructor(
    readonly keyWords: Uint32Array,
    readonly chunkCounter: number,
    readonly flags: number,
  ) {
    this.#chainingValue = keyWords.slice();
  }

  get length(): number {
    return this.#blocksCompressed * BLOCK_LENGTH + this.#bufferLength;
  }

  #startFlag(): number {
    return this.#blocksCompressed === 0 ? CHUNK_START : 0;
  }

  update(input: Uint8Array): void {
    let offset = 0;
    while (offset < input.length) {
      if (this.#bufferLength === BLOCK_LENGTH) {
        this.#chainingValue = compress(
          this.#chainingValue,
          wordsFromBlock(this.#buffer),
          this.chunkCounter,
          BLOCK_LENGTH,
          this.flags | this.#startFlag(),
        ).slice(0, 8);
        this.#blocksCompressed += 1;
        this.#buffer.fill(0);
        this.#bufferLength = 0;
      }
      const take = Math.min(BLOCK_LENGTH - this.#bufferLength, input.length - offset);
      this.#buffer.set(input.subarray(offset, offset + take), this.#bufferLength);
      this.#bufferLength += take;
      offset += take;
    }
  }

  output(): Output {
    return new Output(
      this.#chainingValue,
      wordsFromBlock(this.#buffer),
      this.chunkCounter,
      this.#bufferLength,
      this.flags | this.#startFlag() | CHUNK_END,
    );
  }
}

function parentOutput(left: Uint32Array, right: Uint32Array, keyWords: Uint32Array, flags: number): Output {
  const blockWords = new Uint32Array(16);
  blockWords.set(left, 0);
  blockWords.set(right, 8);
  return new Output(keyWords, blockWords, 0, BLOCK_LENGTH, flags | PARENT);
}

function bytesToHex(bytes: Uint8Array): string {
  let result = "";
  for (const byte of bytes) result += byte.toString(16).padStart(2, "0");
  return result;
}

export function blake3(input: Uint8Array): Uint8Array {
  const keyWords = IV.slice();
  const stack: Uint32Array[] = [];
  let chunk = new ChunkState(keyWords, 0, 0);
  let offset = 0;

  while (offset < input.length) {
    if (chunk.length === CHUNK_LENGTH) {
      let value = chunk.output().chainingValue();
      let totalChunks = chunk.chunkCounter + 1;
      while ((totalChunks & 1) === 0) {
        const left = stack.pop();
        if (left === undefined) throw new Error("BLAKE3 tree stack underflow");
        value = parentOutput(left, value, keyWords, 0).chainingValue();
        totalChunks >>>= 1;
      }
      stack.push(value);
      chunk = new ChunkState(keyWords, chunk.chunkCounter + 1, 0);
    }
    const take = Math.min(input.length - offset, CHUNK_LENGTH - chunk.length);
    chunk.update(input.subarray(offset, offset + take));
    offset += take;
  }

  let output = chunk.output();
  while (stack.length > 0) {
    const left = stack.pop();
    if (left === undefined) throw new Error("BLAKE3 tree stack underflow");
    output = parentOutput(left, output.chainingValue(), keyWords, 0);
  }
  return output.rootBytes(32);
}

export function blake3Hex(input: Uint8Array): string {
  return bytesToHex(blake3(input));
}
