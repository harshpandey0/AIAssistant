import { describe, expect, it } from 'vitest';
import { encryptSecret, decryptSecret, maskSecret } from '../src/common/utils/encryption.js';
import { validateRemoteUrl, validateStdioCommand } from '../src/common/utils/ssrf.js';

describe('Encryption (AES-256-GCM)', () => {
  it('encrypts and decrypts secrets and detects tampering', () => {
    const secret = 'sk-super-secret-api-key-9876543210';
    const encrypted = encryptSecret(secret);

    expect(encrypted).not.toContain(secret);
    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(decryptSecret(encrypted)).toBe(secret);
    expect(maskSecret(secret)).toBe('****3210');

    // Tamper with ciphertext byte
    const parts = encrypted.split(':');
    parts[3] = parts[3]!.slice(0, -2) + (parts[3]!.endsWith('00') ? 'ff' : '00');
    expect(() => decryptSecret(parts.join(':'))).toThrow();
  });
});

describe('SSRF and Stdio Command Guards', () => {
  it('blocks loopback, private IP, metadata, and non-HTTP URLs', async () => {
    await expect(validateRemoteUrl('http://127.0.0.1:8080/mcp')).rejects.toThrow(/blocked/i);
    await expect(validateRemoteUrl('http://169.254.169.254/latest/meta-data')).rejects.toThrow(/blocked/i);
    await expect(validateRemoteUrl('http://10.0.0.5/api')).rejects.toThrow(/blocked/i);
    await expect(validateRemoteUrl('http://localhost:3000/mcp')).rejects.toThrow(/blocked/i);
    await expect(validateRemoteUrl('file:///etc/passwd')).rejects.toThrow(/protocol/i);
  });

  it('allows public HTTPS IP URL without DNS lookup', async () => {
    const parsed = await validateRemoteUrl('https://93.184.216.34/mcp', { resolveDns: false });
    expect(parsed.hostname).toBe('93.184.216.34');
  });

  it('enforces stdio command allowlist and blocks inline eval flags', () => {
    expect(() => validateStdioCommand('bash', ['-c', 'echo hi'], ['npx', 'node'])).toThrow(/not in the allowed/i);
    expect(() => validateStdioCommand('node', ['-e', 'console.log(1)'], ['npx', 'node'])).toThrow(/blocked/i);
    expect(validateStdioCommand('npx', ['-y', '@modelcontextprotocol/server-everything'], ['npx', 'node'])).toEqual({
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-everything'],
    });
  });
});
