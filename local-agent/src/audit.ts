import fs from 'node:fs/promises';
import path from 'node:path';

export type AuditEntry = {
  at: string;
  device?: string;
  action: string;
  detail: string;
};

const entries: AuditEntry[] = [];
const MAX_ENTRIES = 500;
let logFile: string | null = null;

export function initAudit(agentDir: string): void {
  logFile = path.join(agentDir, 'audit.log');
}

export function audit(action: string, detail: string, device?: string): void {
  const entry: AuditEntry = { at: new Date().toISOString(), device, action, detail };
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
  if (logFile) {
    const line = `${entry.at} [${device || '-'}] ${action} ${detail}\n`;
    fs.appendFile(logFile, line, 'utf8').catch(() => {});
  }
}

export function listAudit(limit = 100): AuditEntry[] {
  return entries.slice(-limit).reverse();
}
