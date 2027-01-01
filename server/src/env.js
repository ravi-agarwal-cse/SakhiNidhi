import { config } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));

function loadEnvironmentFile(filePath) {
  const existingKeys = new Set(Object.keys(process.env));
  config({ path: filePath });
  for (const [key, value] of Object.entries(process.env)) {
    if (!existingKeys.has(key) && value === '') delete process.env[key];
  }
}

loadEnvironmentFile(path.resolve(serverDirectory, '../.env'));
loadEnvironmentFile(path.resolve(serverDirectory, '../../.env'));
