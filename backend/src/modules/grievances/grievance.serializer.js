/**
 * Whitelisted DTO serializers.
 * Never pass raw SQL SELECT * rows directly to clients;
 * internal notes and internal attachments are never included for contractors.
 */
export function serializeGrievanceSummary(row) {
  return {
    id: row.id,
    grievanceNumber: row.grievance_number,
    companyId: row.company_id,
    companyName: row.company_name ?? null,
    packageId: row.package_id,
    packageCode: row.package_code ?? null,
    packageName: row.package_name ?? null,
    categoryId: row.category_id,
    categoryName: row.category_name ?? null,
    subject: row.subject,
    description: row.description,
    amount: row.amount != null ? Number(row.amount) : null,
    referenceNo: row.reference_no,
    linkedGrievanceId: row.linked_grievance_id,
    currentLevel: row.current_level,
    status: row.status,
    currentOfficerId: row.current_officer_id,
    currentOfficerName: row.current_officer_name ?? null,
    l1OfficerId: row.l1_officer_id,
    l2OfficerId: row.l2_officer_id,
    l3OfficerId: row.l3_officer_id,
    submittedAt: row.submitted_at,
    slaStartAt: row.sla_start_at,
    ackDue: row.ack_due,
    acknowledgedAt: row.acknowledged_at,
    deadlineOriginal: row.deadline_original,
    deadlineCurrent: row.deadline_current,
    pausedAt: row.paused_at,
    pausedWorkingDays: row.paused_working_days,
    pausedWorkingMinutes: row.paused_working_minutes,
    resolvedAt: row.resolved_at,
    closedAt: row.closed_at,
    reopenCount: row.reopen_count,
    breached: row.breached,
    breachedAt: row.breached_at,
    resolutionSummary: row.resolution_summary,
    slaMode: row.sla_mode
  };
}

export function serializeGrievanceDetail({
  grievance,
  events,
  replies,
  attachments,
  escalations,
  rating,
  role
}) {
  const isContractor = role === 'contractor';

  // Whitelisted public timeline events (never emit internal-only events to contractors)
  const safeEvents = events
    .filter((e) => !isContractor || !String(e.event_type).startsWith('internal_'))
    .map((e) => ({
      id: e.id,
      eventType: e.event_type,
      fromStatus: e.from_status,
      toStatus: e.to_status,
      fromLevel: e.from_level,
      toLevel: e.to_level,
      actorUserId: e.actor_user_id,
      actorName: e.actor_name ?? null,
      originalOfficerId: e.original_officer_id,
      originalOfficerName: e.original_officer_name ?? null,
      actualOfficerId: e.actual_officer_id,
      actualOfficerName: e.actual_officer_name ?? null,
      notes: e.notes,
      createdAt: e.created_at
    }));

  const attsByReply = new Map();
  const rootAttachments = [];
  for (const a of attachments) {
    const item = {
      id: a.id,
      originalName: a.original_name,
      mimeType: a.mime_type,
      sizeBytes: a.size_bytes,
      createdAt: a.created_at
    };
    if (a.reply_id) {
      const list = attsByReply.get(a.reply_id) ?? [];
      list.push(item);
      attsByReply.set(a.reply_id, list);
    } else {
      rootAttachments.push(item);
    }
  }

  return {
    grievance: serializeGrievanceSummary(grievance),
    events: safeEvents,
    replies: replies.map((r) => ({
      id: r.id,
      authorUserId: r.author_user_id,
      authorName: r.author_name ?? null,
      authorRole: r.author_role,
      body: r.body,
      isResolution: r.is_resolution,
      createdAt: r.created_at,
      attachments: attsByReply.get(r.id) ?? []
    })),
    attachments: rootAttachments,
    escalations: escalations.map((esc) => ({
      id: esc.id,
      fromLevel: esc.from_level,
      toLevel: esc.to_level,
      fromOfficerId: esc.from_officer_id,
      toOfficerId: esc.to_officer_id,
      actualToOfficerId: esc.actual_to_officer_id,
      reason: esc.reason,
      escalatedAt: esc.escalated_at,
      newDeadline: esc.new_deadline
    })),
    rating: rating
      ? {
          rating: rating.rating,
          feedback: rating.feedback,
          createdAt: rating.created_at
        }
      : null
  };
}
