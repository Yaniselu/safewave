import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import * as M from './models';

/** Typed access to the SAFEWAVE REST API. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  // ----- profile & festivals
  me() { return this.http.get<M.UserView>('/api/me'); }
  updateProfile(displayName: string) { return this.http.patch<M.UserView>('/api/me', { displayName }); }
  selectFestival(festivalId: string) { return this.http.put<M.UserView>('/api/me/festival', { festivalId }); }
  uploadAvatar(file: Blob) {
    const fd = new FormData();
    fd.append('file', file, 'avatar.jpg');
    return this.http.post<M.UserView>('/api/me/avatar', fd);
  }
  festivals() { return this.http.get<M.FestivalSummary[]>('/api/festivals'); }

  // ----- rewards
  rewards() { return this.http.get<M.RewardsState>('/api/me/rewards'); }
  checkIn() { return this.http.post<M.CheckInResult>('/api/me/rewards/check-in', {}); }
  spin() { return this.http.post<M.SpinResult>('/api/me/rewards/spin', {}); }
  rewardActivity(mission: 'VIEW_MAP' | 'PLAN_ROUTE') { return this.http.post<M.RewardsState>('/api/me/rewards/activity', { mission }); }
  buyReward(item: string) { return this.http.post<M.PurchaseResult>(`/api/me/rewards/shop/${encodeURIComponent(item)}`, {}); }
  equipFrame(frame: string | null) { return this.http.put<M.RewardsState>('/api/me/rewards/frame', { frame }); }
  redeemVoucher(code: string) { return this.http.post<M.RedeemResult>('/api/ops/rewards/redeem', { code }); }
  map(festivalId: string) { return this.http.get<M.MapBundle>(`/api/festivals/${festivalId}/map`); }
  crowd(festivalId: string) { return this.http.get<M.ZoneCrowd[]>(`/api/festivals/${festivalId}/crowd`); }
  activeAlerts(festivalId: string) { return this.http.get<M.AlertView[]>(`/api/festivals/${festivalId}/alerts`); }

  // ----- line-up
  lineup(festivalId: string) { return this.http.get<M.LineupView>(`/api/festivals/${festivalId}/lineup`); }
  star(performanceId: string, on: boolean) {
    return on ? this.http.put<void>(`/api/performances/${performanceId}/favorite`, {}) : this.http.delete<void>(`/api/performances/${performanceId}/favorite`);
  }
  opsLineup(festivalId: string) { return this.http.get<M.LineupView>(`/api/ops/festivals/${festivalId}/lineup`); }
  createPerformance(festivalId: string, body: M.PerformanceSave) { return this.http.post<M.PerformanceView>(`/api/ops/festivals/${festivalId}/lineup`, body); }
  updatePerformance(id: string, body: M.PerformanceSave) { return this.http.put<M.PerformanceView>(`/api/ops/performances/${id}`, body); }
  delayPerformance(id: string, minutes: number, note: string | null, cascade: boolean) {
    return this.http.post<M.PerformanceView[]>(`/api/ops/performances/${id}/delay`, { minutes, note, cascade });
  }
  cancelPerformance(id: string, note: string | null) { return this.http.post<M.PerformanceView>(`/api/ops/performances/${id}/cancel`, { note }); }
  restorePerformance(id: string) { return this.http.post<M.PerformanceView>(`/api/ops/performances/${id}/restore`, {}); }
  deletePerformance(id: string) { return this.http.delete<void>(`/api/ops/performances/${id}`); }
  setNotice(festivalId: string, notice: string | null, level: M.NoticeLevel) {
    return this.http.put<M.LineupView>(`/api/ops/festivals/${festivalId}/notice`, { notice, level });
  }

  // ----- squad
  squad() { return this.http.get<M.SquadView>('/api/squad'); }
  addFriend(code: string) { return this.http.post<M.SquadView>('/api/squad/requests', { code }); }
  acceptFriend(requestId: string) { return this.http.post<M.SquadView>(`/api/squad/requests/${requestId}/accept`, {}); }
  dismissFriend(requestId: string) { return this.http.delete<M.SquadView>(`/api/squad/requests/${requestId}`); }
  removeFriend(userId: string) { return this.http.delete<M.SquadView>(`/api/squad/friends/${userId}`); }
  shareLocation(minutes: number) { return this.http.put<M.SquadView>('/api/squad/sharing', { minutes }); }
  sendLocation(body: { lat: number; lng: number; accuracy: number | null; heading: number | null; simulated: boolean }) {
    return this.http.post<void>('/api/squad/location', body);
  }
  createMeetup(body: { label: string; lat: number; lng: number; meetAt?: string | null }) { return this.http.post<M.SquadView>('/api/squad/meetups', body); }
  deleteMeetup(id: string) { return this.http.delete<M.SquadView>(`/api/squad/meetups/${id}`); }

  // ----- safety (closures & evacuation)
  closures(festivalId: string) { return this.http.get<M.ClosureView[]>(`/api/festivals/${festivalId}/closures`); }
  closeArea(festivalId: string, body: { zoneId?: string | null; path?: M.LngLat[] | null; reason: string }) {
    return this.http.post<M.ClosureView>(`/api/ops/festivals/${festivalId}/closures`, body);
  }
  reopenArea(id: string) { return this.http.delete<void>(`/api/ops/closures/${id}`); }
  startEvacuation(festivalId: string, message: string) { return this.http.post<M.Evacuation>(`/api/ops/festivals/${festivalId}/evacuation`, { message }); }
  endEvacuation(festivalId: string) { return this.http.delete<M.Evacuation>(`/api/ops/festivals/${festivalId}/evacuation`); }

  // ----- admin
  accounts(q?: string, role?: M.Role | null) {
    let params = new HttpParams();
    if (q) params = params.set('q', q);
    if (role) params = params.set('role', role);
    return this.http.get<M.AccountList>('/api/admin/accounts', { params });
  }
  createAccount(body: { email: string; name: string; role: M.Role }) { return this.http.post<M.AccountCredentials>('/api/admin/accounts', body); }
  updateAccount(id: string, body: { role?: M.Role; disabled?: boolean; name?: string }) { return this.http.patch<M.AccountView>(`/api/admin/accounts/${id}`, body); }
  resetAccountPassword(id: string) { return this.http.post<M.AccountCredentials>(`/api/admin/accounts/${id}/reset-password`, {}); }
  audit(limit = 150, action?: string) {
    let params = new HttpParams().set('limit', limit);
    if (action) params = params.set('action', action);
    return this.http.get<M.AuditView[]>('/api/admin/audit', { params });
  }
  changePassword(currentPassword: string, newPassword: string) { return this.http.post<void>('/api/me/password', { currentPassword, newPassword }); }

  // ----- participant
  createReport(festivalId: string, data: { category: M.ReportCategory; description?: string; zoneId?: string | null; lat?: number | null; lng?: number | null; photo?: Blob | null }) {
    const fd = new FormData();
    fd.append('category', data.category);
    if (data.description) fd.append('description', data.description);
    if (data.zoneId) fd.append('zoneId', data.zoneId);
    if (data.lat != null && data.lng != null) { fd.append('lat', String(data.lat)); fd.append('lng', String(data.lng)); }
    if (data.photo) fd.append('photo', data.photo, 'photo.jpg');
    return this.http.post<M.MyReport>(`/api/festivals/${festivalId}/reports`, fd);
  }
  myReports() { return this.http.get<M.MyReport[]>('/api/me/reports'); }
  myReport(id: string) { return this.http.get<M.MyReport>(`/api/me/reports/${id}`); }
  createHelp(festivalId: string, body: { kind: M.HelpKind; description?: string; zoneId?: string | null; shareLocation: boolean; lat?: number | null; lng?: number | null; requestedTeam?: M.RequestedTeam | null }) {
    return this.http.post<M.MyHelpRequest>(`/api/festivals/${festivalId}/help`, body);
  }
  myHelp() { return this.http.get<M.MyHelpRequest[]>('/api/me/help'); }
  notifications() { return this.http.get<M.NotificationView[]>('/api/notifications'); }
  unreadCount() { return this.http.get<{ count: number }>('/api/notifications/unread-count'); }
  /** Velo AI, the participant assistant (Gemini on the server; the key never reaches the app). */
  veloChat(festivalId: string, body: M.VeloRequest) { return this.http.post<M.VeloReply>(`/api/festivals/${festivalId}/velo/chat`, body); }
  veloStatus() { return this.http.get<M.VeloStatus>('/api/velo/status'); }
  markRead(id: string) { return this.http.post<void>(`/api/notifications/${id}/read`, {}); }
  markAllRead() { return this.http.post<void>('/api/notifications/read-all', {}); }
  createLostFound(festivalId: string, data: { kind: 'LOST' | 'FOUND'; title: string; description?: string; zoneId?: string | null; photo?: Blob | null }) {
    const fd = new FormData();
    fd.append('kind', data.kind);
    fd.append('title', data.title);
    if (data.description) fd.append('description', data.description);
    if (data.zoneId) fd.append('zoneId', data.zoneId);
    if (data.photo) fd.append('photo', data.photo, 'photo.jpg');
    return this.http.post<M.LostFoundItem>(`/api/festivals/${festivalId}/lost-found`, fd);
  }
  myLostFound() { return this.http.get<M.LostFoundItem[]>('/api/me/lost-found'); }
  submitFeedback(festivalId: string, body: { rating: number; safetyRating: number | null; comment: string | null }) {
    return this.http.put<M.FeedbackView>(`/api/festivals/${festivalId}/feedback`, body);
  }
  myFeedback(festivalId: string) { return this.http.get<M.FeedbackView | null>(`/api/festivals/${festivalId}/feedback/mine`); }

  // ----- organizers
  overview(fid: string) { return this.http.get<M.Overview>(`/api/ops/festivals/${fid}/overview`); }
  opsScope(fid: string) { return this.http.get<M.OpsScope>(`/api/ops/festivals/${fid}/scope`); }
  debrief(fid: string) { return this.http.get<M.DebriefView>(`/api/ops/festivals/${fid}/debrief`); }
  generateDebrief(fid: string) { return this.http.post<M.DebriefView>(`/api/ops/festivals/${fid}/debrief`, {}); }
  analytics(fid: string, hours: number) { return this.http.get<M.Analytics>(`/api/ops/festivals/${fid}/analytics`, { params: { hours } }); }
  opsReports(fid: string, filters: Record<string, string | number | null | undefined> = {}): Observable<M.OpsReport[]> {
    let params = new HttpParams();
    Object.entries(filters).forEach(([k, v]) => { if (v !== null && v !== undefined && v !== '') params = params.set(k, String(v)); });
    return this.http.get<M.OpsReport[]>(`/api/ops/festivals/${fid}/reports`, { params });
  }
  opsReport(id: string) { return this.http.get<M.OpsReportDetail>(`/api/ops/reports/${id}`); }
  updateReport(id: string, body: { status?: M.ReportStatus; priority?: M.Priority }) { return this.http.patch<M.OpsReport>(`/api/ops/reports/${id}`, body); }
  assignReport(id: string, memberId: string) { return this.http.post<M.OpsReport>(`/api/ops/reports/${id}/assign`, { memberId }); }
  addNote(id: string, message: string) { return this.http.post<M.OpsReport>(`/api/ops/reports/${id}/notes`, { message }); }
  publicUpdate(id: string, message: string) { return this.http.post<M.OpsReport>(`/api/ops/reports/${id}/updates`, { message }); }
  opsHelp(fid: string) { return this.http.get<M.OpsHelpRequest[]>(`/api/ops/festivals/${fid}/help`); }
  assignHelp(id: string, body: { teamId?: string | null; memberId?: string | null }) { return this.http.post<M.OpsHelpRequest>(`/api/ops/help/${id}/assign`, body); }
  resolveHelp(id: string, note: string | null) { return this.http.post<M.OpsHelpRequest>(`/api/ops/help/${id}/resolve`, { note }); }
  messageHelp(id: string, message: string) { return this.http.post<M.OpsHelpRequest>(`/api/ops/help/${id}/message`, { message }); }
  alertHistory(fid: string) { return this.http.get<M.AlertView[]>(`/api/ops/festivals/${fid}/alerts`); }
  publishAlert(fid: string, body: { title: string; message: string; priority: M.AlertPriority; zoneId: string | null; expiresInMinutes: number; aiAssisted: boolean }) {
    return this.http.post<M.AlertView>(`/api/ops/festivals/${fid}/alerts`, body);
  }
  expireAlert(id: string) { return this.http.post<M.AlertView>(`/api/ops/alerts/${id}/expire`, {}); }
  teams(fid: string) { return this.http.get<M.TeamView[]>(`/api/ops/festivals/${fid}/teams`); }
  createTeam(fid: string, name: string, kind: M.TeamKind) { return this.http.post<M.TeamView>(`/api/ops/festivals/${fid}/teams`, { name, kind }); }
  addMember(teamId: string, body: { email: string; displayName: string; title: string; role: M.Role }) {
    return this.http.post<{ member: M.MemberView; temporaryPassword: string | null }>(`/api/ops/teams/${teamId}/members`, body);
  }
  updateMember(id: string, body: { status?: M.MemberStatus; title?: string }) { return this.http.patch<M.MemberView>(`/api/ops/members/${id}`, body); }
  removeMember(id: string) { return this.http.delete<void>(`/api/ops/members/${id}`); }
  myTasks() { return this.http.get<M.StaffTask[]>('/api/ops/me/tasks'); }
  resolveTask(id: string, note: string | null) { return this.http.post<M.StaffTask>(`/api/ops/me/tasks/${id}/resolve`, { note }); }
  verifyTicket(festivalId: string, code: string) { return this.http.post<M.TicketView>(`/api/festivals/${festivalId}/tickets/verify`, { code }); }
  myTickets() { return this.http.get<M.TicketView[]>('/api/me/tickets'); }
  ticketStats(fid: string) { return this.http.get<M.TicketStats>(`/api/ops/festivals/${fid}/tickets/stats`); }
  importTickets(fid: string, codes: string[], ticketType: string | null) { return this.http.post<{ imported: number; skipped: number }>(`/api/ops/festivals/${fid}/tickets`, { codes, ticketType }); }
  myAssignments() { return this.http.get<M.AssignmentView[]>('/api/ops/me/assignments'); }
  updateIntervention(id: string, status: string) { return this.http.patch<M.AssignmentView>(`/api/ops/interventions/${id}`, { status }); }
  aiStatus() { return this.http.get<M.AiStatus>('/api/ops/ai/status'); }
  insights(fid: string, all = false) { return this.http.get<M.InsightView[]>(`/api/ops/festivals/${fid}/ai/insights`, { params: { all } }); }
  acknowledgeInsight(id: string) { return this.http.post<M.InsightView>(`/api/ops/ai/insights/${id}/acknowledge`, {}); }
  dismissInsight(id: string) { return this.http.post<M.InsightView>(`/api/ops/ai/insights/${id}/dismiss`, {}); }
  zoneSummary(fid: string, zoneId: string) { return this.http.get<M.Generated<M.ZoneAssessment>>(`/api/ops/festivals/${fid}/zones/${zoneId}/ai-summary`); }
  ask(fid: string, question: string) { return this.http.post<M.Generated<M.AssistantAnswer>>(`/api/ops/festivals/${fid}/ai/assistant`, { question }); }
  draftAlert(fid: string, zoneId: string) { return this.http.post<M.Generated<M.AlertDraft>>(`/api/ops/festivals/${fid}/ai/alert-draft`, { zoneId }); }
  briefing(fid: string) { return this.http.get<M.Generated<M.FestivalBriefing>>(`/api/ops/festivals/${fid}/ai/briefing`); }
  forecast(fid: string) { return this.http.get<M.ZoneForecast[]>(`/api/ops/festivals/${fid}/crowd/forecast`); }
  opsLostFound(fid: string) { return this.http.get<{ items: M.LostFoundItem[]; suggestions: M.MatchSuggestion[] }>(`/api/ops/festivals/${fid}/lost-found`); }
  matchLostFound(lostId: string, foundId: string) { return this.http.post<void>('/api/ops/lost-found/match', { lostId, foundId }); }
  setLostFoundStatus(id: string, status: string) { return this.http.patch<M.LostFoundItem>(`/api/ops/lost-found/${id}`, { status }); }
  feedbackSummary(fid: string) { return this.http.get<M.FeedbackSummary>(`/api/ops/festivals/${fid}/feedback`); }
  demoReset(fid: string) { return this.http.post<void>(`/api/ops/festivals/${fid}/demo/reset`, {}); }
  demoSurge(fid: string, zoneId: string, densityPct: number, minutes: number) { return this.http.post<void>(`/api/ops/festivals/${fid}/demo/surge`, { zoneId, densityPct, minutes }); }
  demoClearSurge(fid: string) { return this.http.delete<void>(`/api/ops/festivals/${fid}/demo/surge`); }
}
