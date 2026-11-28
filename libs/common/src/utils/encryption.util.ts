// libs/common/src/utils/encryption.util.ts
import * as crypto from 'node:crypto'; // 🌟 FIX 1: Ginamit ang node: prefix para sa SonarQube compliance

export class EncryptionUtil {
  private static readonly ALGORITHM = 'aes-256-gcm';
  private static readonly IV_LENGTH = 16;

  private static getKey(): Buffer {
    // GAP FIX (security): this used to silently fall back to a hardcoded,
    // committed-to-git key when the env var was missing -- meaning
    // production was actually encrypting real pet sensitive data (and
    // waiver signatures) with a key anyone with repo access could read in
    // plain source code. Fail loudly instead: a missing key is a
    // deployment misconfiguration that must be fixed, never silently
    // "handled" with an insecure default. All existing encrypted data was
    // migrated to a real, non-committed key before this change shipped.
    const key = process.env.AES_ENCRYPTION_KEY;
    if (!key) {
      throw new Error(
        'AES_ENCRYPTION_KEY is not set. Set it in your .env file -- there is no fallback.',
      );
    }
    if (key.length !== 32) {
      throw new Error(
        'AES_ENCRYPTION_KEY must be exactly 32 characters long in your .env file',
      );
    }
    return Buffer.from(key, 'utf-8');
  }

  static encrypt(text: string): string {
    if (!text) return text;

    const iv = crypto.randomBytes(this.IV_LENGTH);
    const cipher = crypto.createCipheriv(this.ALGORITHM, this.getKey(), iv);

    let encrypted: string = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');

    const authTag = cipher.getAuthTag().toString('hex');

    return `${iv.toString('hex')}:${encrypted}:${authTag}`;
  }

  static decrypt(encryptedData: string): string {
    if (!encryptedData) return encryptedData;

    const parts = encryptedData.split(':');
    if (parts.length !== 3) return encryptedData;

    // 🌟 FIX 2: Destructuring + Guard Clause.
    // Nawala ang 'as string' code smell ni SonarQube, habang ligtas pa rin sa undefined error ng TS Strict Mode!
    const [ivHex, encryptedTextHex, authTagHex] = parts;
    if (!ivHex || !encryptedTextHex || !authTagHex) {
      return encryptedData;
    }

    try {
      const iv = Buffer.from(ivHex, 'hex');
      const authTag = Buffer.from(authTagHex, 'hex');

      const decipher = crypto.createDecipheriv(
        this.ALGORITHM,
        this.getKey(),
        iv,
      );
      decipher.setAuthTag(authTag);

      let decrypted: string = decipher.update(encryptedTextHex, 'hex', 'utf8');
      decrypted += decipher.final('utf8');

      return decrypted;
    } catch (error) {
      // 🌟 FIX 3: Mas malinis na narrowing para sa unknown error types na gusto ni SonarQube
      const err = error instanceof Error ? error : new Error(String(error));
      console.error('[EncryptionUtil] Decryption failed:', err.message);
      return '[ENCRYPTED DATA UNREADABLE]';
    }
  }
}
