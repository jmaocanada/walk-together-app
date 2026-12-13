import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import type { Locale } from './plan';
import type { Program } from './programs';

export type InviteType = 'user' | 'admin' | 'both';
type Role = 'participant' | 'admin';
export type Group = 'brothers' | 'sisters';
export type Account = {
  roles: Role[];
  profile: { email: string; phone: string; group: Group; locale: Locale };
};

const app = initializeApp({ projectId: 'demo-walk-together', apiKey: 'demo-walk-together' });
export const auth = getAuth(app);
connectAuthEmulator(auth, window.location.origin, { disableWarnings: true });
const functions = getFunctions(app);
const port = Number(window.location.port || (window.location.protocol === 'https:' ? 443 : 80));
connectFunctionsEmulator(functions, window.location.hostname, port);

export const getAccount = httpsCallable<void, { account: Account | null; hasInvitation: boolean }>(functions, 'getAccount');
export const checkInvitation = httpsCallable<{ code: string }, { valid: boolean }>(functions, 'checkInvitation');
export const register = httpsCallable<{ code: string; email: string; password: string }, { created: boolean }>(functions, 'register');
export const redeemInvite = httpsCallable<{ code: string; phone?: string; group?: string; locale?: Locale }, Account>(functions, 'redeemInvite');
export const issueInvite = httpsCallable<{ type: InviteType }, { code: string; expiresAt: number }>(functions, 'issueInvite');
export const revokeInvite = httpsCallable<{ code: string }, { revoked: boolean }>(functions, 'revokeInvite');
export const listPrograms = httpsCallable<{ admin?: boolean }, Program[]>(functions, 'listPrograms');
export const importEphesians = httpsCallable<void, Program>(functions, 'importEphesians');
export const saveProgram = httpsCallable<Program & { publish: boolean }, Program>(functions, 'saveProgram');
export const archiveProgram = httpsCallable<{ id: string }, Program>(functions, 'archiveProgram');
