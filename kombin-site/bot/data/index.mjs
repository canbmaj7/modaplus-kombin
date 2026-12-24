// App-facing v1 contract, unchanged for Kıvrım v2.
import { createDataClient } from './client.mjs';
let instance;
const client = () => instance ??= createDataClient();
export async function byCodes(codes, options) { return client().byCodes(codes, options); }
export async function search(options) { return client().search(options); }
export async function getProfile(userId) {
  // No configuration or network work for guests.
  if (typeof userId !== 'string' || !userId.trim()) return { colors:[], support:{}, source:'context' };
  try { return await client().getProfile(userId); }
  catch { return { colors:[], support:{}, source:'context' }; }
}
