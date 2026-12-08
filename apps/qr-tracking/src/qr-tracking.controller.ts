import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { QrTrackingService } from './qr-tracking.service';

@Controller()
export class QrTrackingController {
  constructor(private readonly qrTrackingService: QrTrackingService) {}

  // =====================================
  // SPRINT 6: FEEDBACK & REPORTS
  // =====================================
  @MessagePattern({ cmd: 'submit_feedback' })
  async submitFeedback(@Payload() data: any) {
    return this.qrTrackingService.submitFeedback(data);
  }

  @MessagePattern({ cmd: 'get_feedback' })
  async getFeedback(@Payload() data: { token: string; limit: number }) {
    return this.qrTrackingService.getFeedback(data);
  }

  @MessagePattern({ cmd: 'get_daily_activity' })
  async getDailyActivity(
    @Payload() data: { token: string; target_date: string },
  ) {
    return this.qrTrackingService.getDailyActivity(data);
  }

  @MessagePattern({ cmd: 'get_sla_compliance' })
  async getSlaCompliance(
    @Payload() data: { token: string; month: string; year: string },
  ) {
    return this.qrTrackingService.getSlaCompliance(data);
  }

  @MessagePattern({ cmd: 'get_photo_task_compliance' })
  async getPhotoTaskCompliance(
    @Payload() data: { token: string; month: string; year: string },
  ) {
    return this.qrTrackingService.getPhotoTaskCompliance(data);
  }

  @MessagePattern({ cmd: 'get_executive_dashboard' })
  async getExecutiveDashboard(
    @Payload()
    data: {
      token: string;
      roleId?: number;
      month: string;
      year: string;
    },
  ) {
    return this.qrTrackingService.getExecutiveDashboard(data);
  }

  // =====================================
  // GAP FIX: Create Pet Profile
  // =====================================
  @MessagePattern({ cmd: 'create_pet' })
  async createPet(@Payload() data: any) {
    return this.qrTrackingService.createPetProfile(data);
  }

  @MessagePattern({ cmd: 'get_my_pets' })
  async getMyPets(
    @Payload()
    data: {
      token: string;
      ownerId: string;
      page?: string;
      pageSize?: string;
    },
  ) {
    return this.qrTrackingService.getMyPets(data);
  }

  @MessagePattern({ cmd: 'deactivate_pet' })
  async deactivatePet(@Payload() data: { token: string; petId: string }) {
    return this.qrTrackingService.deactivatePet(data);
  }

  @MessagePattern({ cmd: 'update_pet' })
  async updatePet(
    @Payload() data: { token: string; petId: string } & Record<string, any>,
  ) {
    return this.qrTrackingService.updatePetProfile(data);
  }

  // =====================================
  // SPRINT 2: EXISTING WORKFLOWS
  // =====================================
  @MessagePattern({ cmd: 'generate_qr' })
  async generateQr(@Payload() data: { token: string; petId: string }) {
    return this.qrTrackingService.generatePetQrCode(data.token, data.petId);
  }

  @MessagePattern({ cmd: 'lookup_qr' })
  async lookupQr(@Payload() data: { token: string; qrString: string }) {
    return this.qrTrackingService.lookupPetByQr(data.token, data.qrString);
  }

  @MessagePattern({ cmd: 'process_check_in' })
  async processCheckIn(
    @Payload()
    data: {
      token: string;
      qrString: string;
      serviceRequestId: string;
    },
  ) {
    return this.qrTrackingService.masterCheckInWorkflow(
      data.token,
      data.qrString,
      data.serviceRequestId,
    );
  }

  @MessagePattern({ cmd: 'check_out_kennel' })
  async checkOutKennel(@Payload() data: { token: string; kennel_id: string }) {
    return this.qrTrackingService.checkOutKennel(data);
  }

  @MessagePattern({ cmd: 'reassign_kennel' })
  async reassignKennel(
    @Payload()
    data: { token: string; from_kennel_id: string; to_kennel_id: string },
  ) {
    return this.qrTrackingService.reassignKennel(data);
  }

  @MessagePattern({ cmd: 'check_out_kennel_bulk' })
  async checkOutKennelBulk(
    @Payload() data: { token: string; kennel_ids: string[] },
  ) {
    return this.qrTrackingService.checkOutKennelBulk(data);
  }

  @MessagePattern({ cmd: 'get_kennel_list' })
  async getKennelList(
    @Payload()
    data: {
      token: string;
      status?: string;
      page?: string;
      pageSize?: string;
    },
  ) {
    return this.qrTrackingService.getKennelList(data);
  }

  // =====================================
  // SPRINT 5: REAL-TIME TRACKING API
  // =====================================
  @MessagePattern({ cmd: 'scan_kennel' })
  async scanKennel(@Payload() data: { token: string; kennel_id: string }) {
    return this.qrTrackingService.scanKennel(data);
  }

  // GAP FIX: the gateway needs a service_request's booking_id to resolve
  // the booking's service_type_id for the essential-vs-add-on POS scan
  // check (inventory/booking own those pieces, not qr_tracking -- no
  // microservice-to-microservice calls, so the gateway fetches this first).
  @MessagePattern({ cmd: 'get_service_request' })
  async getServiceRequest(
    @Payload() data: { token: string; service_request_id: string },
  ) {
    return this.qrTrackingService.getServiceRequest(data);
  }

  @MessagePattern({ cmd: 'log_activity' })
  async logActivity(@Payload() data: any) {
    return this.qrTrackingService.logActivity(data);
  }

  @MessagePattern({ cmd: 'update_status' })
  async updateStatus(
    @Payload()
    data: {
      token: string;
      service_request_id: string;
      new_status: string;
    },
  ) {
    return this.qrTrackingService.updateStatus(data);
  }

  @MessagePattern({ cmd: 'get_activity_feed' })
  async getActivityFeed(@Payload() data: { token: string; pet_id: string }) {
    return this.qrTrackingService.getActivityFeed(data);
  }

  @MessagePattern({ cmd: 'create_live_update' })
  async createLiveUpdate(
    @Payload()
    data: {
      token: string;
      bookingId: string;
      petId?: string;
      title: string;
      caption?: string;
      mediaBase64: string;
      mime: string;
    },
  ) {
    return this.qrTrackingService.createLiveUpdate(data);
  }

  @MessagePattern({ cmd: 'list_live_updates_for_pet' })
  async listLiveUpdatesForPet(
    @Payload() data: { token: string; petId: string },
  ) {
    return this.qrTrackingService.listLiveUpdatesForPet(data);
  }

  @MessagePattern({ cmd: 'list_live_updates_for_pet_with_ai_check' })
  async listLiveUpdatesForPetWithAiCheck(
    @Payload() data: { token: string; petId: string; roleId: number },
  ) {
    return this.qrTrackingService.listLiveUpdatesForPetWithAiCheck(data);
  }

  // =====================================
  // PHOTO AI CHECK
  // =====================================
  @MessagePattern({ cmd: 'get_ai_check_settings' })
  async getAiCheckSettings() {
    return this.qrTrackingService.getAiCheckSettings();
  }

  @MessagePattern({ cmd: 'set_ai_check_settings' })
  async setAiCheckSettings(@Payload() data: { token: string; mode: string }) {
    return this.qrTrackingService.setAiCheckSettings(data);
  }

  @MessagePattern({ cmd: 'get_pending_photo_checks' })
  async getPendingPhotoChecks(@Payload() data: { limit?: number }) {
    return this.qrTrackingService.getPendingPhotoChecks(data);
  }

  @MessagePattern({ cmd: 'post_photo_check_result' })
  async postPhotoCheckResult(
    @Payload()
    data: {
      update_id: string;
      match: boolean;
      confidence: number;
      observed: string;
      reason: string;
      model: string;
    },
  ) {
    return this.qrTrackingService.postPhotoCheckResult(data);
  }

  @MessagePattern({ cmd: 'get_ai_check_queue' })
  async getAiCheckQueue(
    @Payload()
    data: {
      status?: string;
      from?: string;
      to?: string;
      page?: string;
      pageSize?: string;
    },
  ) {
    return this.qrTrackingService.getAiCheckQueue(data);
  }

  @MessagePattern({ cmd: 'review_ai_check' })
  async reviewAiCheck(
    @Payload()
    data: {
      token: string;
      update_id: string;
      review_outcome: string;
    },
  ) {
    return this.qrTrackingService.reviewAiCheck(data);
  }

  @MessagePattern({ cmd: 'get_ai_check_report' })
  async getAiCheckReport(@Payload() data: { from?: string; to?: string }) {
    return this.qrTrackingService.getAiCheckReport(data);
  }

  // =====================================
  // FACILITY CARE SCHEDULE
  // =====================================
  @MessagePattern({ cmd: 'list_care_tasks' })
  async listCareTasks(@Payload() data: { token: string }) {
    return this.qrTrackingService.listCareTasks(data);
  }

  @MessagePattern({ cmd: 'create_care_task' })
  async createCareTask(@Payload() data: { token: string; task: any }) {
    return this.qrTrackingService.createCareTask(data);
  }

  @MessagePattern({ cmd: 'update_care_task' })
  async updateCareTask(
    @Payload() data: { token: string; taskId: string; task: any },
  ) {
    return this.qrTrackingService.updateCareTask(data);
  }

  @MessagePattern({ cmd: 'delete_care_task' })
  async deleteCareTask(@Payload() data: { token: string; taskId: string }) {
    return this.qrTrackingService.deleteCareTask(data);
  }

  @MessagePattern({ cmd: 'list_care_completions' })
  async listCareCompletions(
    @Payload() data: { token: string; from: string; to: string },
  ) {
    return this.qrTrackingService.listCareCompletions(data);
  }

  @MessagePattern({ cmd: 'set_care_completion' })
  async setCareCompletion(
    @Payload()
    data: {
      token: string;
      completion: { task_id: string; date: string; done: boolean };
    },
  ) {
    return this.qrTrackingService.setCareCompletion(data);
  }

  @MessagePattern({ cmd: 'list_routine_completions' })
  async listRoutineCompletions(
    @Payload() data: { token: string; bookingIds: string[] },
  ) {
    return this.qrTrackingService.listRoutineCompletions(data);
  }

  @MessagePattern({ cmd: 'set_routine_completion' })
  async setRoutineCompletion(
    @Payload()
    data: {
      token: string;
      completion: { booking_id: string; step_key: string; done: boolean };
    },
  ) {
    return this.qrTrackingService.setRoutineCompletion(data);
  }

  @MessagePattern({ cmd: 'get_routine_taxonomy' })
  async getRoutineTaxonomy(
    @Payload()
    data: {
      bookingId: string;
      serviceType: string;
      appointmentTime: string;
      petId: string | null;
      typeOption?: string | null;
      hourlyDuration?: number | null;
      addOnKeys?: string[] | null;
    },
  ) {
    return this.qrTrackingService.getRoutineTaxonomy(data);
  }

  // =====================================
  // PET BELONGINGS (check-in)
  // =====================================
  @MessagePattern({ cmd: 'get_belongings' })
  async getBelongings(@Payload() data: { token: string; bookingId: string }) {
    return this.qrTrackingService.getBelongings(data);
  }

  @MessagePattern({ cmd: 'get_belongings_bulk' })
  async getBelongingsBulk(
    @Payload() data: { token: string; bookingIds: string[] },
  ) {
    return this.qrTrackingService.getBelongingsBulk(data);
  }

  @MessagePattern({ cmd: 'save_belongings' })
  async saveBelongings(
    @Payload() data: { token: string; bookingId: string; belongings: any },
  ) {
    return this.qrTrackingService.saveBelongings(data);
  }

  // =====================================
  // STAFF: ALL PETS
  // =====================================
  @MessagePattern({ cmd: 'get_all_pets' })
  async getAllPets(
    @Payload()
    data: {
      token: string;
      search?: string;
      page?: string;
      pageSize?: string;
    },
  ) {
    return this.qrTrackingService.getAllPets(data);
  }

  // =====================================
  // PROMOTIONS
  // =====================================
  @MessagePattern({ cmd: 'list_promotions' })
  async listPromotions() {
    return this.qrTrackingService.listPromotions();
  }

  @MessagePattern({ cmd: 'create_promotion' })
  async createPromotion(
    @Payload() data: { token: string; promotion: any; callerRoleId: number },
  ) {
    return this.qrTrackingService.createPromotion(data);
  }

  @MessagePattern({ cmd: 'update_promotion' })
  async updatePromotion(
    @Payload()
    data: {
      token: string;
      promotionId: string;
      promotion: any;
      callerRoleId: number;
    },
  ) {
    return this.qrTrackingService.updatePromotion(data);
  }

  @MessagePattern({ cmd: 'review_promotion' })
  async reviewPromotion(
    @Payload()
    data: {
      token: string;
      promotionId: string;
      decision: 'approved' | 'rejected';
      reason?: string;
    },
  ) {
    return this.qrTrackingService.reviewPromotion(data);
  }

  @MessagePattern({ cmd: 'delete_promotion' })
  async deletePromotion(
    @Payload() data: { token: string; promotionId: string },
  ) {
    return this.qrTrackingService.deletePromotion(data);
  }

  @MessagePattern({ cmd: 'list_all_promotions' })
  async listAllPromotions() {
    return this.qrTrackingService.listAllPromotions();
  }

  @MessagePattern({ cmd: 'archive_promotion' })
  async archivePromotion(
    @Payload() data: { token: string; promotionId: string },
  ) {
    return this.qrTrackingService.archivePromotion(data);
  }

  @MessagePattern({ cmd: 'restore_promotion' })
  async restorePromotion(
    @Payload() data: { token: string; promotionId: string },
  ) {
    return this.qrTrackingService.restorePromotion(data);
  }

  // =====================================
  // AUDIT LOG (moved from the gateway)
  // =====================================
  @MessagePattern({ cmd: 'list_audit_log' })
  async listAuditLog(@Payload() data: { page?: string; pageSize?: string }) {
    return this.qrTrackingService.listAuditLog(data);
  }

  @MessagePattern({ cmd: 'create_notification' })
  async createNotification(
    @Payload()
    data: {
      audience: string;
      title: string;
      body: string;
      link?: string | null;
    },
  ) {
    return this.qrTrackingService.createNotification(data);
  }

  @MessagePattern({ cmd: 'list_notifications' })
  async listNotifications(
    @Payload() data: { callerId: string; roleId: number; unreadOnly?: boolean },
  ) {
    return this.qrTrackingService.listNotifications(data);
  }

  @MessagePattern({ cmd: 'mark_notifications_read' })
  async markNotificationsRead(
    @Payload()
    data: {
      callerId: string;
      roleId: number;
      notificationIds?: string[];
    },
  ) {
    return this.qrTrackingService.markNotificationsRead(data);
  }

  @MessagePattern({ cmd: 'mark_sop_complete' })
  async markSopComplete(
    @Payload() data: { completedBy: string; itemId: string; date?: string },
  ) {
    return this.qrTrackingService.markSopComplete(data);
  }

  @MessagePattern({ cmd: 'unmark_sop_complete' })
  async unmarkSopComplete(@Payload() data: { itemId: string; date?: string }) {
    return this.qrTrackingService.unmarkSopComplete(data);
  }

  @MessagePattern({ cmd: 'list_sop_completions' })
  async listSopCompletions(@Payload() data: { date?: string }) {
    return this.qrTrackingService.listSopCompletions(data);
  }

  @MessagePattern({ cmd: 'list_sop_items' })
  async listSopItems(@Payload() data: { role?: string }) {
    return this.qrTrackingService.listSopItems(data);
  }

  @MessagePattern({ cmd: 'create_sop_item' })
  async createSopItem(
    @Payload() data: { role: string; shift: string; text: string },
  ) {
    return this.qrTrackingService.createSopItem(data);
  }

  @MessagePattern({ cmd: 'update_sop_item' })
  async updateSopItem(
    @Payload() data: { itemId: string; shift?: string; text?: string },
  ) {
    return this.qrTrackingService.updateSopItem(data);
  }

  @MessagePattern({ cmd: 'deactivate_sop_item' })
  async deactivateSopItem(@Payload() data: { itemId: string }) {
    return this.qrTrackingService.deactivateSopItem(data);
  }

  @MessagePattern({ cmd: 'create_inquiry' })
  async createInquiry(
    @Payload()
    data: { owner_id?: string; name: string; email?: string; text: string },
  ) {
    return this.qrTrackingService.createInquiry(data);
  }

  @MessagePattern({ cmd: 'list_inquiries' })
  async listInquiries(@Payload() data: { status?: string }) {
    return this.qrTrackingService.listInquiries(data);
  }

  @MessagePattern({ cmd: 'answer_inquiry' })
  async answerInquiry(
    @Payload()
    data: { inquiryId: string; reply: string; answeredBy: string },
  ) {
    return this.qrTrackingService.answerInquiry(data);
  }

  @MessagePattern({ cmd: 'mark_inquiries_notified' })
  async markInquiriesNotified(@Payload() data: { inquiryIds: string[] }) {
    return this.qrTrackingService.markInquiriesNotified(data);
  }

  @MessagePattern({ cmd: 'get_reports_operations_summary' })
  async getReportsOperationsSummary(
    @Payload() data: { from: string; to: string },
  ) {
    return this.qrTrackingService.getReportsOperationsSummary(data);
  }

  @MessagePattern({ cmd: 'list_marketing_calendar' })
  async listMarketingCalendar() {
    return this.qrTrackingService.listMarketingCalendar();
  }

  @MessagePattern({ cmd: 'create_marketing_entry' })
  async createMarketingEntry(
    @Payload()
    data: {
      createdBy: string;
      date: string;
      title: string;
      platform: string;
      type: string;
      status?: string;
      notes?: string;
    },
  ) {
    return this.qrTrackingService.createMarketingEntry(data);
  }

  @MessagePattern({ cmd: 'update_marketing_entry' })
  async updateMarketingEntry(
    @Payload()
    data: {
      entryId: string;
      date?: string;
      title?: string;
      platform?: string;
      type?: string;
      status?: string;
      notes?: string;
    },
  ) {
    return this.qrTrackingService.updateMarketingEntry(data);
  }

  @MessagePattern({ cmd: 'delete_marketing_entry' })
  async deleteMarketingEntry(@Payload() data: { entryId: string }) {
    return this.qrTrackingService.deleteMarketingEntry(data);
  }

  @MessagePattern({ cmd: 'record_weigh_in' })
  async recordWeighIn(
    @Payload() data: { recordedBy: string; petId: string; weightKg: number },
  ) {
    return this.qrTrackingService.recordWeighIn(data);
  }

  @MessagePattern({ cmd: 'get_latest_weigh_in' })
  async getLatestWeighIn(
    @Payload() data: { petId: string; callerId?: string; roleId?: number },
  ) {
    return this.qrTrackingService.getLatestWeighIn(data);
  }

  @MessagePattern({ cmd: 'set_feeding_instructions' })
  async setFeedingInstructions(
    @Payload()
    data: {
      recordedBy: string;
      roleId: number;
      petId: string;
      foodName?: string;
      gramsPerMeal?: number;
      mealsPerDay?: number;
    },
  ) {
    return this.qrTrackingService.setFeedingInstructions(data);
  }

  @MessagePattern({ cmd: 'get_feeding_instructions' })
  async getFeedingInstructions(
    @Payload() data: { petId: string; callerId?: string; roleId?: number },
  ) {
    return this.qrTrackingService.getFeedingInstructions(data);
  }

  @MessagePattern({ cmd: 'set_food_supply' })
  async setFoodSupply(
    @Payload()
    data: {
      recordedBy: string;
      petId: string;
      petName?: string;
      ownerName?: string;
      foodName?: string;
      foodLeftGrams: number;
      gramsPerDay?: number;
    },
  ) {
    return this.qrTrackingService.setFoodSupply(data);
  }

  @MessagePattern({ cmd: 'get_food_supply' })
  async getFoodSupply(
    @Payload() data: { petId: string; callerId?: string; roleId?: number },
  ) {
    return this.qrTrackingService.getFoodSupply(data);
  }

  @MessagePattern({ cmd: 'mark_food_alert_notified' })
  async markFoodAlertNotified(
    @Payload() data: { petId: string; notifiedBy: string },
  ) {
    return this.qrTrackingService.markFoodAlertNotified(data);
  }

  @MessagePattern({ cmd: 'get_food_alerts' })
  async getFoodAlerts() {
    return this.qrTrackingService.getFoodAlerts();
  }

  @MessagePattern({ cmd: 'add_grooming_recommendation' })
  async addGroomingRecommendation(
    @Payload()
    data: { petId: string; groomerId: string; text: string; nextVisit?: string },
  ) {
    return this.qrTrackingService.addGroomingRecommendation(data);
  }

  @MessagePattern({ cmd: 'list_grooming_recommendations' })
  async listGroomingRecommendations(@Payload() data: { petId: string }) {
    return this.qrTrackingService.listGroomingRecommendations(data);
  }

  // =====================================
  // STAFF SHIFT SCHEDULE + ATTENDANCE (moved from the gateway)
  // =====================================
  @MessagePattern({ cmd: 'get_staff_schedule' })
  async getStaffSchedule(@Payload() data: { token: string; staffId: string }) {
    return this.qrTrackingService.getStaffSchedule(data);
  }

  @MessagePattern({ cmd: 'get_staff_schedule_bulk' })
  async getStaffScheduleBulk(
    @Payload() data: { token: string; staffIds: string[] },
  ) {
    return this.qrTrackingService.getStaffScheduleBulk(data);
  }

  @MessagePattern({ cmd: 'set_staff_schedule' })
  async setStaffSchedule(
    @Payload() data: { token: string; staffId: string; schedule: any },
  ) {
    return this.qrTrackingService.setStaffSchedule(data);
  }

  @MessagePattern({ cmd: 'get_staff_attendance' })
  async getStaffAttendance(
    @Payload() data: { token: string; staffId: string },
  ) {
    return this.qrTrackingService.getStaffAttendance(data);
  }

  @MessagePattern({ cmd: 'get_staff_attendance_bulk' })
  async getStaffAttendanceBulk(
    @Payload() data: { token: string; staffIds: string[] },
  ) {
    return this.qrTrackingService.getStaffAttendanceBulk(data);
  }

  @MessagePattern({ cmd: 'clock_in' })
  async clockIn(@Payload() data: { token: string }) {
    return this.qrTrackingService.clockIn(data);
  }

  @MessagePattern({ cmd: 'clock_out' })
  async clockOut(@Payload() data: { token: string }) {
    return this.qrTrackingService.clockOut(data);
  }

  @MessagePattern({ cmd: 'mark_attendance' })
  async markAttendance(
    @Payload() data: { token: string; staffId: string; mark: any },
  ) {
    return this.qrTrackingService.markAttendance(data);
  }

  @MessagePattern({ cmd: 'get_staff_assignments' })
  async getStaffAssignments(
    @Payload() data: { token: string; staffId: string },
  ) {
    return this.qrTrackingService.getStaffAssignments(data);
  }

  // =====================================
  // PUBLIC LANDING PAGE HIGHLIGHTS
  // =====================================
  @MessagePattern({ cmd: 'get_landing_highlights' })
  async getLandingHighlights() {
    return this.qrTrackingService.getLandingHighlights();
  }

  // =====================================
  // BUSINESS SETTINGS
  // =====================================
  @MessagePattern({ cmd: 'get_business_settings' })
  async getBusinessSettings() {
    return this.qrTrackingService.getBusinessSettings();
  }

  @MessagePattern({ cmd: 'update_business_settings' })
  async updateBusinessSettings(
    @Payload() data: { updatedBy: string } & Record<string, any>,
  ) {
    return this.qrTrackingService.updateBusinessSettings(data);
  }
}
