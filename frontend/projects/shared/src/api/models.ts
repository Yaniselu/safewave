// Mirrors the backend DTOs (io.safewave.*Dtos). Keep in sync with the Java records.
export type Role = 'PARTICIPANT' | 'STAFF' | 'MANAGER' | 'ADMIN';
export type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type CrowdLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type ReportCategory = 'CROWDED_AREA' | 'LONG_QUEUE' | 'LOST_ITEM' | 'INFRASTRUCTURE' | 'MEDICAL' | 'OTHER';
export type ReportStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'DISMISSED';
export type HelpKind = 'UNWELL' | 'INJURY' | 'LOST_PERSON' | 'UNSAFE' | 'ACCESSIBILITY' | 'OTHER';
export type HelpStatus = 'RECEIVED' | 'ASSIGNED' | 'RESOLVED';
export type AlertPriority = 'INFO' | 'WARNING' | 'CRITICAL';
export type ZoneKind = 'STAGE' | 'BEACH' | 'ENTRANCE' | 'CAMPING' | 'FOOD' | 'CHILL' | 'SERVICE';
export type VenueKind = 'STAGE' | 'MEDICAL' | 'INFO' | 'WATER' | 'TOILET' | 'FOOD' | 'BAR' | 'ENTRANCE' | 'EXIT' | 'CHARGING' | 'LOCKER' | 'SECURITY';
export type TeamKind = 'COMMAND' | 'MEDICAL' | 'SECURITY' | 'OPERATIONS' | 'INFO';
export type MemberStatus = 'AVAILABLE' | 'BUSY' | 'OFF_DUTY';
export type InsightKind = 'ATTENTION' | 'DUPLICATE_CLUSTER' | 'CROWD_RISK';
export type InsightStatus = 'OPEN' | 'ACKNOWLEDGED' | 'DISMISSED';
export type LngLat = [number, number];

export interface UserView {
  id: string; email: string; displayName: string; role: Role; avatarUrl: string | null;
  selectedFestivalId: string | null; organizerFestivalIds: string[];
}
export interface AuthResponse { accessToken: string; expiresIn: number; user: UserView; }
export interface DemoAccount { key: string; label: string; description: string; role: Role; }

export interface FestivalSummary {
  id: string; slug: string; name: string; tagline: string; locationName: string;
  startsAt: string; endsAt: string; status: 'UPCOMING' | 'LIVE' | 'ENDED';
}
export interface FestivalDetail extends FestivalSummary {
  centerLat: number; centerLng: number; defaultZoom: number; bearing: number; emergencyInfo: string;
  notice: string | null; noticeLevel: NoticeLevel | null; evacuation: Evacuation;
}
export type NoticeLevel = 'INFO' | 'DELAY' | 'WARNING';
export interface Evacuation { active: boolean; message: string | null; startedAt: string | null; }
/** A zone or walkway segment closed by organizers; navigation routes around it. */
export interface ClosureView { id: string; zoneId: string | null; zoneName: string | null; path: LngLat[] | null; reason: string; createdAt: string; }
export interface ZoneView {
  id: string; code: string; name: string; kind: ZoneKind; description: string; capacity: number;
  polygon: LngLat[]; centerLat: number; centerLng: number;
}
export interface VenueView {
  id: string; zoneId: string | null; kind: VenueKind; name: string; description: string | null;
  lat: number; lng: number; footprint: LngLat[] | null; heightM: number; openHours: string | null;
}
export interface ZoneCrowd {
  zoneId: string; densityPct: number; level: CrowdLevel; peopleEstimate: number; capacity: number;
  trend: number; source: 'SIMULATED' | 'SENSOR' | 'MANUAL'; recordedAt: string | null;
}
export interface ZoneAttention { zoneId: string; activeReports: number; flagged: boolean; }
export interface MapBundle {
  festival: FestivalDetail; zones: ZoneView[]; venues: VenueView[]; crowd: ZoneCrowd[]; attention: ZoneAttention[]; closures: ClosureView[];
}

export interface EventView { id: number; kind: string; message: string; internal: boolean; actor: string; createdAt: string; }
export interface MyReport {
  id: string; festivalId: string; category: ReportCategory; categoryLabel: string; description: string | null;
  zoneId: string | null; zoneName: string | null; status: ReportStatus; photoUrl: string | null;
  createdAt: string; updatedAt: string; updates: EventView[];
}
export interface MemberRef {
  id: string; userId: string; name: string; title: string | null; teamId: string; team: string; teamKind: TeamKind; status: MemberStatus;
}
export interface AiView {
  status: 'PENDING' | 'DONE' | 'FALLBACK' | 'FAILED'; category: ReportCategory | null; priority: Priority | null;
  confidence: number | null; reasoning: string | null; provider: string | null; analyzedAt: string | null;
}
export interface OpsReport {
  id: string; festivalId: string; zoneId: string | null; zoneName: string | null; category: ReportCategory; categoryLabel: string;
  description: string | null; photoUrl: string | null; lat: number | null; lng: number | null; status: ReportStatus;
  priority: Priority; effectivePriority: Priority; ai: AiView; duplicateOfId: string | null; duplicateCount: number;
  assignee: MemberRef | null; reporterName: string; demoData: boolean; createdAt: string; updatedAt: string; resolvedAt: string | null;
}
export interface OpsReportDetail { report: OpsReport; events: EventView[]; similar: OpsReport[]; duplicates: OpsReport[]; }

export interface MyHelpRequest {
  id: string; festivalId: string; kind: HelpKind; kindLabel: string; description: string | null; zoneId: string | null;
  zoneName: string | null; locationShared: boolean; status: HelpStatus; assignedTeam: string | null;
  resolutionNote: string | null; createdAt: string; updatedAt: string; requestedTeam: RequestedTeam | null;
}
export interface OpsHelpRequest extends MyHelpRequest {
  lat: number | null; lng: number | null; priority: Priority; assignedTeamId: string | null; assignee: MemberRef | null;
  requesterName: string; demoData: boolean; resolvedAt: string | null; requesterVerified: boolean;
}
/** Who a participant asks to come (never the command team). */
export type RequestedTeam = 'MEDICAL' | 'SECURITY' | 'OPERATIONS' | 'INFO';
export const REQUESTED_TEAM_LABEL: Record<RequestedTeam, string> = { MEDICAL: 'Medics', SECURITY: 'Security', OPERATIONS: 'Festival staff', INFO: 'Info team' };

export interface TicketView { festivalId: string; festivalName: string; ticketType: string; verifiedAt: string; }
export interface TicketStats { total: number; verified: number; }
export interface SocialProviders { google: boolean; apple: boolean; }
export type InterventionStatus = 'ASSIGNED' | 'EN_ROUTE' | 'ON_SITE' | 'COMPLETED' | 'CANCELLED';
export interface StaffTask {
  id: string; status: InterventionStatus; assignedAt: string; type: 'report' | 'help'; refId: string; title: string;
  detail: string | null; zoneName: string | null; lat: number | null; lng: number | null; priority: Priority;
  personName: string | null; createdAt: string; requestedTeam: RequestedTeam | null;
}

export interface AlertView {
  id: string; festivalId: string; zoneId: string | null; zoneName: string | null; title: string; message: string;
  priority: AlertPriority; source: 'MANUAL' | 'AI_ASSISTED' | 'SYSTEM'; active: boolean; publishedAt: string; expiresAt: string | null;
}
export interface NotificationView {
  id: string; kind: 'REPORT_UPDATE' | 'HELP_UPDATE' | 'ALERT' | 'CROWD' | 'SYSTEM' | 'LINEUP' | 'FRIEND'; title: string; body: string;
  refType: string | null; refId: string | null; read: boolean; createdAt: string;
}

export interface InsightView {
  id: string; festivalId: string; zoneId: string | null; zoneName: string | null; kind: InsightKind; severity: Priority;
  title: string; summary: string; recommendations: string[]; evidence: Record<string, unknown>; provider: string;
  status: InsightStatus; createdAt: string; updatedAt: string;
}
export interface Generated<T> { result: T; provider: string; fallback: boolean; generatedAt: string; }
export interface ZoneAssessment { severity: Priority; title: string; summary: string; recommendations: string[]; basedOn: string[]; }
export interface AssistantAnswer { answer: string; basedOn: string[]; suggestedActions: string[]; }
export interface AlertDraft { title: string; message: string; priority: AlertPriority; }
export interface FestivalBriefing { headline: string; highlights: string[]; zonesNeedingAttention: string[]; basedOn: string[]; }
export interface AiStatus { provider: string; claudeConfigured: boolean; model: string | null; serverSideFallback: boolean; }
export interface ZoneForecast {
  zoneId: string; zoneName: string; densityPct: number; projectedPct: number; slopePerMin: number;
  projectedLevel: CrowdLevel; riskScore: number; samples: number;
}

export interface MemberView {
  id: string; userId: string; name: string; email: string | null; title: string | null; status: MemberStatus;
  role: Role; activeAssignments: number; you: boolean;
}
export interface TeamView { id: string; name: string; kind: TeamKind; members: MemberView[]; }
export interface AssignmentView { id: string; status: string; reportId: string | null; helpRequestId: string | null; assignedAt: string; }

export interface Kpis {
  activeReports: number; openReports: number; inProgressReports: number; urgentReports: number; openHelp: number;
  resolvedLast24h: number; avgResolutionMin: number | null; staffOnDuty: number; staffAvailable: number; staffBusy: number;
  attendanceEstimate: number; capacityTotal: number; activeAlerts: number; openInsights: number; duplicatesMerged: number;
}
export interface ZoneRow {
  zoneId: string; name: string; kind: ZoneKind; densityPct: number; level: CrowdLevel; trend: number; peopleEstimate: number;
  capacity: number; activeReports: number; openHelp: number; flagged: boolean;
}
export interface ActivityItem { type: string; title: string; detail: string; severity: Priority; refType: string; refId: string; at: string; }
export interface Overview {
  kpis: Kpis; zones: ZoneRow[]; categoriesLast24h: Record<string, number>; activity: ActivityItem[]; crowdSource: string; generatedAt: string;
}
export interface Bucket { at: string; counts: Record<string, number>; }
export interface Analytics {
  /** 0 = the whole event. */ hours: number; since: string; bucketSeconds: number; reports: Bucket[]; help: Bucket[];
  crowd: { zoneId: string; name: string; points: { at: string; densityPct: number; peakPct: number }[] }[];
  resolution: { category: string; resolved: number; avgMinutes: number | null }[];
  zoneRanking: { zoneId: string; name: string; reports: number }[];
  teams: { teamId: string; team: string; kind: TeamKind; members: number; busy: number; available: number; offDuty: number; completedLast24h: number }[];
  ai: { analyzed: number; fallback: number; agreed: number; reclassified: number; duplicates: number; insightsLast24h: number; avgConfidence: number | null };
  organizer?: OrganizerStats;
}
export interface OrganizerStats {
  ticketsTotal: number; ticketsVerified: number; helpByTeam: Record<string, number>; helpResolved: number;
  avgHelpResolutionMin: number | null; helpWaitingOver10Min: number; helpFromVerified: number;
}
export interface LostFoundItem {
  id: string; kind: 'LOST' | 'FOUND'; title: string; description: string | null; zoneId: string | null; zoneName: string | null;
  photoUrl: string | null; status: 'OPEN' | 'MATCHED' | 'CLAIMED' | 'CLOSED'; matchedItemId: string | null; createdAt: string;
  /** Staff only (Control). */ reporterName?: string | null;
}
export interface MatchSuggestion { lostId: string; foundId: string; score: number; reasons: string[]; }
export interface FeedbackView { rating: number; safetyRating: number | null; comment: string | null; createdAt: string; }
export interface FeedbackSummary { count: number; averageRating: number | null; averageSafety: number | null; distribution: number[]; recent: FeedbackView[]; }

export interface ApiProblem { status: number; code?: string; detail?: string; fields?: Record<string, string>; }

export const CATEGORY_LABEL: Record<ReportCategory, string> = {
  CROWDED_AREA: 'Crowded area', LONG_QUEUE: 'Long queue', LOST_ITEM: 'Lost item',
  INFRASTRUCTURE: 'Infrastructure issue', MEDICAL: 'Medical assistance needed', OTHER: 'Other',
};
export const HELP_LABEL: Record<HelpKind, string> = {
  UNWELL: 'Feeling unwell', INJURY: 'Injury', LOST_PERSON: 'Lost friend or child', UNSAFE: 'I feel unsafe',
  ACCESSIBILITY: 'Accessibility support', OTHER: 'Other',
};
export const STATUS_LABEL: Record<ReportStatus, string> = { OPEN: 'Open', IN_PROGRESS: 'In progress', RESOLVED: 'Resolved', DISMISSED: 'Dismissed' };
export const HELP_STATUS_LABEL: Record<HelpStatus, string> = { RECEIVED: 'Received', ASSIGNED: 'Assigned', RESOLVED: 'Resolved' };

export interface VeloMessage { role: 'user' | 'velo'; text: string; }
export interface VeloRequest { messages: VeloMessage[]; lat?: number | null; lng?: number | null; }
export interface VeloAction {
  type: 'NAVIGATE' | 'OPEN' | 'CALL'; targetKind: 'ZONE' | 'VENUE' | null; targetId: string | null; label: string;
  screen: 'REPORT' | 'HELP' | 'EMERGENCY' | 'LOST_FOUND' | 'TICKET' | '112' | null;
}
export interface VeloReply { reply: string; actions: VeloAction[]; engine: string; emergency: boolean; }
export interface VeloStatus { name: string; engine: string; ai: boolean; }

// ----- line-up
export type PerformanceStatus = 'SCHEDULED' | 'DELAYED' | 'CANCELLED';
export interface StageView { id: string; name: string; zoneId: string | null; }
export interface PerformanceView {
  id: string; stageId: string; stage: string; zoneId: string | null; artist: string; genre: string | null; description: string | null;
  startsAt: string; endsAt: string; originalStartsAt: string; delayMinutes: number; status: PerformanceStatus; note: string | null;
  favorite: boolean; fans: number; updatedAt: string;
}
export interface LineupView { notice: string | null; noticeLevel: NoticeLevel | null; stages: StageView[]; performances: PerformanceView[]; serverTime: string; }
export interface PerformanceSave { stageId: string; artist: string; genre?: string | null; description?: string | null; startsAt: string; endsAt: string; }

// ----- squad
export interface SquadPosition { lat: number; lng: number; accuracy: number | null; heading: number | null; simulated: boolean; updatedAt: string; }
export interface SquadFriend { userId: string; name: string; avatarUrl: string | null; since: string | null; sharing: boolean; position: SquadPosition | null; }
export interface SquadRequest { id: string; userId: string; name: string; createdAt: string; }
export interface SquadMeetup { id: string; createdBy: string; createdByName: string; label: string; lat: number; lng: number; meetAt: string | null; expiresAt: string; }
export interface SquadView {
  friendCode: string; sharing: { active: boolean; until: string | null }; friends: SquadFriend[];
  incoming: SquadRequest[]; outgoing: SquadRequest[]; meetups: SquadMeetup[];
}
export interface SquadLocationEvent { userId: string; name: string; position: SquadPosition | null; }

// ----- admin
export interface AccountView { id: string; email: string; name: string; role: Role; disabled: boolean; createdAt: string; lastLogin: string | null; teams: string[]; }
export interface AccountList { accounts: AccountView[]; participants: number; organizers: number; }
export interface AccountCredentials { account: AccountView; temporaryPassword: string; }
export interface AuditView { id: number; at: string; actor: string; action: string; entityType: string | null; entityId: string | null; detail: string | null; }
// ----- rewards (daily check-in, wheel, missions, badges, shop)
export interface RewardMission { id: string; title: string; description: string; points: number; icon: string; done: boolean; }
export interface RewardBadge { id: string; title: string; description: string; icon: string; earnedAt: string | null; }
export interface BadgeEarned { id: string; title: string; icon: string; }
export interface WheelSlice { id: string; label: string; shortLabel: string; kind: 'NOTHING' | 'POINTS' | 'EXTRA_SPIN' | 'VOUCHER'; points: number; chance: number; color: string | null; icon: string; }
export interface ShopItem { id: string; kind: 'FRAME' | 'POWER_UP' | 'VOUCHER'; group: string; name: string; description: string; where: string; cost: number; icon: string; accent: string; held: number; limit: number; }
export interface Voucher { id: string; item: string; name: string; description: string; where: string; icon: string; accent: string; code: string; status: 'ACTIVE' | 'REDEEMED' | 'EXPIRED'; createdAt: string; redeemedAt: string | null; }
export interface LedgerEntry { delta: number; reason: string; detail: string | null; at: string; }
export interface RewardsState {
  balance: number; max: number; lifetimeEarned: number; streak: number; bestStreak: number; checkedInToday: boolean;
  freeSpinAvailable: boolean; bonusSpins: number; nextResetAt: string; equippedFrame: string | null;
  missions: RewardMission[]; badges: RewardBadge[]; wheel: WheelSlice[]; shop: ShopItem[]; vouchers: Voucher[]; history: LedgerEntry[];
}
export interface CheckInResult { streak: number; points: number; credited: number; badges: BadgeEarned[]; state: RewardsState; }
export interface SpinResult { index: number; sliceId: string; won: boolean; credited: number; message: string; voucher: Voucher | null; badges: BadgeEarned[]; state: RewardsState; }
export interface PurchaseResult { item: string; voucher: Voucher | null; badges: BadgeEarned[]; state: RewardsState; }
export interface RedeemResult { valid: boolean; item: string; holder: string; message: string; redeemedAt: string | null; }

export type TeamKindName = 'COMMAND' | 'MEDICAL' | 'SECURITY' | 'OPERATIONS' | 'INFO';
/** What this staff member may see in Control (enforced by the server on every call). */
export interface OpsScope {
  full: boolean; teams: TeamKindName[]; topics: string[]; reportCategories: string[];
  lostFound: boolean; insights: boolean; manager: boolean;
}

export interface DebriefCount { name: string; count: number; }
export interface DebriefZoneStat {
  zone: string; kind: string; capacity: number; peakDensityPct: number; avgDensityPct: number; reports: number; medical: number;
  crowding: number; queues: number; infrastructure: number; helpRequests: number; lostItems: number; closures: number; alerts: number;
}
export interface DebriefData {
  festival: string; location: string; startsAt: string; endsAt: string; generatedAt: string; festivalEnded: boolean;
  reports: { total: number; resolved: number; dismissed: number; stillOpen: number; duplicatesMerged: number; avgResolutionMin: number | null;
    highOrCritical: number; byCategory: DebriefCount[]; resolutionByCategory: { category: string; resolved: number; avgMinutes: number | null }[] };
  help: { total: number; resolved: number; unresolved: number; avgResolutionMin: number | null; slowerThan10Min: number; byKind: DebriefCount[]; byTeam: DebriefCount[] };
  lostFound: { lost: number; found: number; reunited: number; stillOpen: number; commonItems: string[] };
  feedback: { responses: number; avgRating: number | null; avgSafetyRating: number | null; ratingDistribution: number[] };
  zones: DebriefZoneStat[]; hours: { hour: string; reports: number; help: number }[];
  safety: { alerts: number; criticalAlerts: number; alertTitles: string[]; closures: number; closureReasons: string[]; evacuations: number };
  teams: { team: string; kind: string; members: number; assignmentsCompleted: number }[];
  ai: { reportsAnalyzed: number; reclassified: number; insights: number };
  crowdSimulated: boolean;
}
export interface DebriefFinding { title: string; detail: string; }
export interface DebriefRecommendation { title: string; why: string; area: string; impact: 'HIGH' | 'MEDIUM' | 'LOW' | string; effort: string; }
export interface DebriefNote { name: string; note: string; }
export interface FestivalDebrief {
  headline: string; summary: string; wentWell: DebriefFinding[]; problems: DebriefFinding[]; recommendations: DebriefRecommendation[];
  zones: DebriefNote[]; teams: DebriefNote[]; addNextYear: string[]; dataCaveats: string[];
}
export interface DebriefView {
  state: 'NONE' | 'GENERATING' | 'READY' | 'FAILED'; debrief: FestivalDebrief | null; provider: string | null; fallback: boolean;
  generatedAt: string | null; startedAt: string | null; error: string | null; data: DebriefData | null;
  stats: { reports: number; help: number; lostFound: number; feedback: number; alerts: number; closures: number; zones: number; teams: number } | null;
}
