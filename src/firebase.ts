import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { getFunctions, httpsCallable } from 'firebase/functions';
import type { Locale } from './plan';
import type { Program } from './programs';
import type { Activity } from './messages';

export type InviteType = 'user' | 'admin' | 'both';
export type InvitationSet = { codes: Record<InviteType, string>; expiresAt: number };
type Role = 'participant' | 'admin';
export type Group = 'brothers' | 'sisters';
export type Account = {
  roles: Role[];
  profile: { email: string | null; phone: string; group: Group; locale: Locale; displayName?: string };
};

export const isStaging = import.meta.env.MODE === 'staging';
export const phoneAuthEnabled = !isStaging || import.meta.env.VITE_ENABLE_PHONE_AUTH === 'true';
export const app = initializeApp(isStaging ? {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
} : { projectId: 'demo-walk-together', apiKey: 'demo-walk-together' });
export const auth = getAuth(app);
if (!isStaging) connectAuthEmulator(auth, window.location.origin, { disableWarnings: true });
// The dev server proxies callables to the local emulator over the page's origin.
const functions = getFunctions(app, isStaging ? 'us-central1' : `${window.location.origin}/demo-walk-together/us-central1`);

export const getAccount = httpsCallable<void, { account: Account | null; hasInvitation: boolean }>(functions, 'getAccount');
export const registerPushDevice = httpsCallable<{ token: string; locale: Locale }, { id: string }>(functions, 'registerPushDevice');
export const unregisterPushDevice = httpsCallable<{ id: string }, { removed: boolean }>(functions, 'unregisterPushDevice', { timeout: 8000 });
export const checkInvitation = httpsCallable<{ code: string }, { valid: boolean }>(functions, 'checkInvitation');
export type TermsAcceptance = { version: string; locale: Locale; accepted: true };
type Registration = { code: string; terms: TermsAcceptance };
export const register = httpsCallable<Registration & { email: string; password: string }, { created: boolean }>(functions, 'register');
export const registerPhone = httpsCallable<Registration & { phoneNumber: string }, { ready: boolean }>(functions, 'registerPhone');
export const redeemInvite = httpsCallable<{ code: string; phone?: string; group?: string; locale?: Locale; displayName?: string }, Account>(functions, 'redeemInvite');
export const updateDisplayName = httpsCallable<{ displayName: string }, { displayName: string }>(functions, 'updateDisplayName');
export const issueInvite = httpsCallable<void, InvitationSet>(functions, 'issueInvite');
export const revokeInvite = httpsCallable<{ code: string }, { revoked: boolean }>(functions, 'revokeInvite');
export const listPrograms = httpsCallable<{ admin?: boolean }, Program[]>(functions, 'listPrograms');
export const importEphesians = httpsCallable<void, Program>(functions, 'importEphesians');
export const saveProgram = httpsCallable<Program & { publish: boolean }, Program>(functions, 'saveProgram');
export const archiveProgram = httpsCallable<{ id: string }, Program>(functions, 'archiveProgram');

export type PlanScope = { programId: string; planId: string };
type CycleScope = PlanScope & { cycleId: string };
export type ParticipantSchedule = {
  today: string;
  streak: number;
  programs: Program[];
  plans: Array<PlanScope & { enrolled: boolean; active: boolean; open: boolean; visible: boolean; partnerName?: string | null }>;
};
export const participantHome = httpsCallable<void, ParticipantSchedule>(functions, 'participantHome');
export type CheckInRecord = { done: Activity[]; shared: boolean; confirmed: Activity[] };
export type CallStatus = 'proposed' | 'accepted' | 'declined' | 'canceled';
export type CallAction = 'propose' | 'accept' | 'decline' | 'cancel';
export type CallPlan = { startsAt: number; revision: number; status: CallStatus; proposedByYou: boolean };
export type Participation = {
  enrolled: boolean; archived: boolean; memberCode: string; pairId: string | null;
  own: CheckInRecord | null; partner: { displayName: string | null; checkIn: CheckInRecord } | null;
  call: CallPlan | null; churchTimeZone: string; callSchedulingOpen: boolean;
  completedPairs?: number;
};
export type RosterEntry = { id: string; code: string; displayName: string | null; group: Group; pairId: string | null; partnerId: string | null };
export type PairNotice = {
  id: string;
  kind: 'paired' | 'pending' | 'partner-message' | 'partner-upload' | 'partner-check-in' | 'cycle-started'
    | 'plan-started' | 'first-pair-completed' | `call-${CallStatus}`;
  programId: string; planId: string; cycleId?: string; threadId?: string; partnerAssigned?: boolean; partnerName?: string; pairNames?: string[]; createdAt: number; read: boolean;
};
export const joinPlan = httpsCallable<PlanScope, { joined: boolean }>(functions, 'joinPlan');
export const getParticipation = httpsCallable<CycleScope & { includePairCount?: boolean }, Participation>(functions, 'getParticipation');
export const saveCycleCheckIn = httpsCallable<CycleScope & { activity?: Activity; checked?: boolean; prior: Activity[]; pairId: string | null }, CheckInRecord>(functions, 'saveCycleCheckIn');
export const acknowledgeCycle = httpsCallable<CycleScope & { pairId: string; activity: Activity }, { acknowledged: boolean }>(functions, 'acknowledgeCycle');
export const updateCallPlan = httpsCallable<CycleScope & { pairId: string; action: CallAction; startsAt?: number; revision: number }, CallPlan>(functions, 'updateCallPlan');
export const pairingRoster = httpsCallable<PlanScope, RosterEntry[]>(functions, 'pairingRoster');
export const announcePairings = httpsCallable<PlanScope, { sent: number }>(functions, 'announcePairings');
export const reassignPair = httpsCallable<PlanScope & { first: string; second: string; firstPair: string | null; secondPair: string | null }, { assigned: boolean }>(functions, 'reassignPair');
export const pairInbox = httpsCallable<void, PairNotice[]>(functions, 'pairInbox');
export type NoticeAction = 'read' | 'unread' | 'delete';
export const readPairNotice = httpsCallable<{ id: string; createdAt: number; action: NoticeAction }, { read: boolean; changed: boolean }>(functions, 'readPairNotice');
export type PartnerThreadInfo = { id: string; name: string | null; startedAt: number; expiry: number | null };
export type PartnerMessage = { id: string; kind: 'text' | 'photo' | 'audio'; text: string | null; createdAt: number; mine: boolean; mime: string | null };
type ThreadScope = CycleScope & { pairId: string };
export const listPartnerUploads = httpsCallable<ThreadScope, PartnerMessage[]>(functions, 'listPartnerUploads');
export const listPartnerThreads = httpsCallable<CycleScope, PartnerThreadInfo[]>(functions, 'listPartnerThreads');
export const listPartnerMessages = httpsCallable<ThreadScope & { cursor?: string }, { items: PartnerMessage[]; cursor: string | null }>(functions, 'listPartnerMessages');
export const sendPartnerMessage = httpsCallable<ThreadScope & { kind: PartnerMessage['kind']; text?: string; base64?: string; mime?: string }, PartnerMessage>(functions, 'sendPartnerMessage');
export const readPartnerMedia = httpsCallable<ThreadScope & { id: string }, { base64: string; mime: string }>(functions, 'readPartnerMedia');
export const deletePartnerMessage = httpsCallable<ThreadScope & { id: string }, { removed: boolean }>(functions, 'deletePartnerMessage');
export type EnrollmentTotals = { enrolled: number; paired: number; pending: number };
export type CompletionTotals = Record<Activity | 'eligible' | 'complete', number> & { confirmed: Record<Activity, number> };
export type ReportCycle = CompletionTotals & { id: string; start: string; end: string; upcoming: boolean; paired: number; pending: number; checkedIn: number };
export type ReportParticipant = {
  code: string; displayName: string | null; eligible: number; selfCheckIns: number; confirmations: number; completedCycles: number;
};
export type ReportPlan = {
  id: string; title: Record<Locale, string>; enrollment: EnrollmentTotals; completion: CompletionTotals;
  cycles: ReportCycle[]; participants: ReportParticipant[];
};
export type SeasonReport = {
  today: string; timeZone: string; enrollment: EnrollmentTotals; completion: CompletionTotals;
  plans: ReportPlan[];
};
type CheckInReportRow = Pick<ReportParticipant, 'code' | 'displayName'> & {
  cycleNumber: number; start: string; end: string; done: Activity[]; confirmed: Activity[]; complete: boolean;
};
export type ScriptureEdition = 'web' | 'cus';
export type ScriptureLookup = {
  attribution: string;
  source: string;
  passages: Array<{ book: string; passage: string; text: string | null }>;
};
export const completionReport = httpsCallable<{ programId: string }, SeasonReport>(functions, 'completionReport');
export const checkInReportDetails = httpsCallable<PlanScope & { cursor?: string }, {
  rows: CheckInReportRow[]; nextCursor: string | null;
}>(functions, 'checkInReportDetails');
export const cycleScripture = httpsCallable<CycleScope & { edition: ScriptureEdition }, ScriptureLookup>(functions, 'cycleScripture');
export const previewScripture = httpsCallable<{ edition: ScriptureEdition; references: Array<{ book: string; passage: string }> }, ScriptureLookup>(functions, 'previewScripture');
