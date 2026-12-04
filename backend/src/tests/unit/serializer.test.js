import { describe, it, expect } from 'vitest';
import { serializeGrievanceDetail } from '../../modules/grievances/grievance.serializer.js';
import { resolveStoredFilePath } from '../../modules/files/files.service.js';

describe('Serializer Privacy & File Path Safety', () => {
  it('strips internal_* events and never exposes internal fields for contractors', () => {
    const detail = serializeGrievanceDetail({
      grievance: {
        id: 1,
        grievance_number: 'GRV-2026-0001',
        company_id: 1,
        company_name: 'Apex Infra',
        package_id: 1,
        package_code: 'PKG-01',
        package_name: 'Corridor',
        category_id: 1,
        category_name: 'Payment delay',
        subject: 'Bill delay',
        description: 'Details',
        amount: '1000.00',
        reference_no: 'IPC-1',
        linked_grievance_id: null,
        current_level: 1,
        status: 'Under review',
        current_officer_id: 3,
        current_officer_name: 'Officer',
        l1_officer_id: 3,
        l2_officer_id: 5,
        l3_officer_id: 7,
        submitted_at: '2026-12-01T10:00:00Z',
        sla_start_at: '2026-12-01T10:00:00Z',
        ack_due: '2026-12-03T12:30:00Z',
        acknowledged_at: '2026-12-01T12:00:00Z',
        deadline_original: '2026-12-09T12:30:00Z',
        deadline_current: '2026-12-09T12:30:00Z',
        paused_at: null,
        paused_working_days: 0,
        paused_working_minutes: 0,
        resolved_at: null,
        closed_at: null,
        reopen_count: 0,
        breached: false,
        breached_at: null,
        resolution_summary: null,
        sla_mode: 'days',
        secret_internal_column: 'SHOULD_NEVER_PASS_THROUGH'
      },
      events: [
        { id: 1, event_type: 'submitted', notes: 'Public event', created_at: '2026-12-01T10:00:00Z' },
        { id: 2, event_type: 'internal_note_added', notes: 'TOP_SECRET_NOTE', created_at: '2026-12-01T11:00:00Z' }
      ],
      replies: [],
      attachments: [],
      escalations: [],
      rating: null,
      role: 'contractor'
    });

    const json = JSON.stringify(detail);
    expect(json).not.toContain('SHOULD_NEVER_PASS_THROUGH');
    expect(json).not.toContain('TOP_SECRET_NOTE');
    expect(detail.events).toHaveLength(1);
    expect(detail.events[0].eventType).toBe('submitted');
  });

  it('sanitizes stored file names against directory traversal', () => {
    const resolved = resolveStoredFilePath('../../etc/passwd');
    expect(resolved.endsWith('passwd')).toBe(true);
    expect(resolved).not.toContain('etc');
  });
});
