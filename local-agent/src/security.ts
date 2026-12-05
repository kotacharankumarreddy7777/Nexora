import crypto from 'node:crypto';

export type Device = {
  id: string;
  name: string;
  tokenHash: string;
  createdAt: string;
  lastSeenAt: string;
  revoked: boolean;
};

const devices = new Map<string, Device>();

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function mintToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function registerDevice(name: string): { device: Device; token: string } {
  const token = mintToken();
  const device: Device = {
    id: crypto.randomUUID(),
    name: name.trim() || 'PWA device',
    tokenHash: hashToken(token),
    createdAt: new Date().toISOString(),
    lastSeenAt: new Date().toISOString(),
    revoked: false,
  };
  devices.set(device.id, device);
  return { device, token };
}

export function listDevices(): Omit<Device, 'tokenHash'>[] {
  return [...devices.values()].map(({ tokenHash: _drop, ...rest }) => rest);
}

export function findDeviceByToken(token: string): Device | undefined {
  if (!token) return undefined;
  const wanted = Buffer.from(hashToken(token), 'hex');
  for (const device of devices.values()) {
    if (device.revoked) continue;
    const stored = Buffer.from(device.tokenHash, 'hex');
    if (stored.length === wanted.length && crypto.timingSafeEqual(stored, wanted)) {
      device.lastSeenAt = new Date().toISOString();
      return device;
    }
  }
  return undefined;
}

export function revokeDevice(id: string): boolean {
  const device = devices.get(id);
  if (!device) return false;
  device.revoked = true;
  return true;
}

export function deviceCount(): number { return devices.size; }
