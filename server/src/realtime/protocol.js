import * as encoding from 'lib0/encoding';

/** First varint of every frame. web/lib/provider.js uses the same values. */
export const MESSAGE = { SYNC: 0, AWARENESS: 1, EVENT: 2 };

export const CLOSE = { BAD_MESSAGE: 4400, ACCESS_CHANGED: 4403, GONE: 4410 };

export function frame(type, write) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, type);
  write(encoder);
  return encoding.toUint8Array(encoder);
}

export const eventFrame = (event) =>
  frame(MESSAGE.EVENT, (encoder) => encoding.writeVarString(encoder, JSON.stringify(event)));
