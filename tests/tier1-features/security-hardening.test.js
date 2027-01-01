import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Tier 1: Security Hardening & Secret Sanitation', () => {
  const rootDir = path.resolve(__dirname, '../../');

  it('TC13.1 - Source code scan: No hardcoded JWT tokens or private API keys in client src', () => {
    const srcDir = path.resolve(rootDir, 'src');
    const files = [];

    function collectFiles(dir) {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          collectFiles(fullPath);
        } else if (/\.(js|jsx|ts|tsx)$/.test(entry.name)) {
          files.push(fullPath);
        }
      }
    }

    collectFiles(srcDir);
    expect(files.length).toBeGreaterThan(0);

    const sensitivePatterns = [
      /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/, // JWT regex
      /AIzaSy[A-Za-z0-9_-]{33}/, // Google API Key
      /sk_live_[0-9a-zA-Z]{24}/, // Stripe secret
      /-----BEGIN (RSA|EC|OPENSSH) PRIVATE KEY-----/ // Private keys
    ];

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      for (const pattern of sensitivePatterns) {
        expect(pattern.test(content)).toBe(false);
      }
    }
  });

  it('TC13.2 - Gitignore contains rules ignoring .env and sensitive environment files', () => {
    const gitignorePath = path.resolve(rootDir, '.gitignore');
    expect(fs.existsSync(gitignorePath)).toBe(true);

    const gitignoreContent = fs.readFileSync(gitignorePath, 'utf8');
    expect(gitignoreContent).toMatch(/\.env/);
    expect(gitignoreContent).toMatch(/\.env\.\*/);
  });

  it('TC13.3 - Index.html implements Content-Security-Policy and security meta tags', () => {
    const indexPath = path.resolve(rootDir, 'index.html');
    expect(fs.existsSync(indexPath)).toBe(true);

    const indexHtml = fs.readFileSync(indexPath, 'utf8');
    expect(indexHtml).toContain('Content-Security-Policy');
    expect(indexHtml).toContain('default-src');
    expect(indexHtml).toContain('X-Content-Type-Options');
    expect(indexHtml).toContain('nosniff');
  });

  it('TC13.4 - Safe DOM manipulation without vulnerable innerHTML injection', () => {
    const srcDir = path.resolve(rootDir, 'src');
    const files = [];

    function collectFiles(dir) {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          collectFiles(fullPath);
        } else if (/\.(js|jsx)$/.test(entry.name)) {
          files.push(fullPath);
        }
      }
    }

    collectFiles(srcDir);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      // If dangerouslySetInnerHTML is used, it must be paired with DOMPurify sanitization
      if (content.includes('dangerouslySetInnerHTML')) {
        expect(content).toMatch(/DOMPurify\.sanitize/);
      }
    }
  });

  it('TC13.5 - Client sync uses the API without bundling MongoDB credentials', () => {
    const syncFilePath = path.resolve(rootDir, 'src/lib/sync.js');
    expect(fs.existsSync(syncFilePath)).toBe(true);

    const syncContent = fs.readFileSync(syncFilePath, 'utf8');
    expect(syncContent).toContain('/api/sync/push');
    expect(syncContent).toContain('/api/sync/pull');
    const apiConfig = fs.readFileSync(path.resolve(rootDir, 'src/lib/api.js'), 'utf8');
    expect(apiConfig).toContain('VITE_API_BASE_URL');
    expect(apiConfig).not.toMatch(/MONGODB_URI|DATA_ENCRYPTION_KEY|JWT_SECRET/);
  });

  it('TC13.6 - Environment templates configure MongoDB/API without Supabase packages', () => {
    const envTemplate = fs.readFileSync(path.resolve(rootDir, '.env.example'), 'utf8');
    for (const variable of [
      'MONGODB_URI=',
      'JWT_SECRET=',
      'DATA_ENCRYPTION_KEY=',
      'CORS_ORIGINS=',
      'VITE_API_BASE_URL=',
      'EXPO_PUBLIC_API_BASE_URL='
    ]) {
      expect(envTemplate).toContain(variable);
    }

    const rootPackage = JSON.parse(fs.readFileSync(path.resolve(rootDir, 'package.json'), 'utf8'));
    const mobilePackage = JSON.parse(fs.readFileSync(path.resolve(rootDir, 'mobile/package.json'), 'utf8'));
    expect(rootPackage.dependencies['@supabase/supabase-js']).toBeUndefined();
    expect(mobilePackage.dependencies['@supabase/supabase-js']).toBeUndefined();
  });
});
