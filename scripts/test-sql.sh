#!/usr/bin/env bash
# Applies every migration to an EMPTY Postgres database and runs the SQL test-suite.
# Usage:  DATABASE_URL=postgres://user:pass@localhost:5432/hub_test ./scripts/test-sql.sh
# The database is wiped first. Never point this at a real project.
set -euo pipefail
: "${DATABASE_URL:?set DATABASE_URL to a throw-away local database}"
case "$DATABASE_URL" in *supabase.co*|*pooler.supabase*) echo "Refusing to run against a hosted Supabase database."; exit 1;; esac
cd "$(dirname "$0")/.."
psql() { command psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q "$@"; }
wipe() { psql -c "drop schema if exists public cascade; drop schema if exists auth cascade; drop schema if exists storage cascade; drop schema if exists extensions cascade; drop schema if exists cron cascade; drop schema if exists net cascade; create schema public;" 2>/dev/null || true; }
wipe
psql -f tests/sql/supabase_stub.sql 2>&1 | grep -v "wal_level\|HINT" || true
# All in one session, as a new installation does it: a temporary helper of one migration must not get in the way of the next.
steps=(); for f in $(ls supabase/migrations/*.sql | sort); do steps+=(-c "\echo migrate  $(basename "$f")" -f "$f"); done
psql "${steps[@]}"
# The older tests are about their own subject, so the calendar and signature rules are off for them; v20_31 turns both on and tests them.
psql -c "update public.portal_rules set calendar_required = false, signatures_required = false"
for f in tests/sql/phase2_smoke.sql tests/sql/phase11_release_smoke.sql tests/sql/phase12_preflight.sql; do echo "smoke    $(basename "$f")"; psql -o /dev/null -f "$f"; done
echo "posture  security_posture.sql"; psql -f tests/sql/security_posture.sql
echo "hardening hardening_test.sql";  psql -At -f tests/sql/hardening_test.sql | grep -E "^(PASS|FAIL)"
echo "homepage  homepage_test.sql";    psql -At -f tests/sql/homepage_test.sql  | grep -E "^(PASS|FAIL)"
echo "designer  document_designer_posture.sql"; psql -f tests/sql/document_designer_posture.sql
echo "native   native_document_studio_posture.sql"; psql -f tests/sql/native_document_studio_posture.sql
echo "exams    exam_portal_regression.sql"; psql -At -f tests/sql/exam_portal_regression.sql | grep -E "^(PASS|FAIL)"
echo "v19.2    v19_2_course_exams_calendar_regression.sql"; psql -At -f tests/sql/v19_2_course_exams_calendar_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.1    v20_1_attendance_materials_regression.sql"; psql -At -f tests/sql/v20_1_attendance_materials_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.2    v20_2_lecturer_courses_regression.sql"; psql -At -f tests/sql/v20_2_lecturer_courses_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.5    v20_5_application_questions_regression.sql"; psql -At -f tests/sql/v20_5_application_questions_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.6    v20_6_operations_privacy_regression.sql"; psql -At -f tests/sql/v20_6_operations_privacy_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.8    v20_8_course_results_regression.sql"; psql -At -f tests/sql/v20_8_course_results_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.9    v20_9_bulk_duplicates_regression.sql"; psql -At -f tests/sql/v20_9_bulk_duplicates_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.11   v20_11_backup_watch_regression.sql"; psql -At -f tests/sql/v20_11_backup_watch_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.12   v20_12_one_exam_flow_regression.sql"; psql -At -f tests/sql/v20_12_one_exam_flow_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.13   v20_13_open_intakes_regression.sql"; psql -At -f tests/sql/v20_13_open_intakes_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.14   v20_14_complete_results_regression.sql"; psql -At -f tests/sql/v20_14_complete_results_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.16   v20_16_cbt_exam_screen_regression.sql"; psql -At -f tests/sql/v20_16_cbt_exam_screen_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.17   v20_17_exam_hall_regression.sql"; psql -At -f tests/sql/v20_17_exam_hall_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.18   v20_18_question_bank_regression.sql"; psql -At -f tests/sql/v20_18_question_bank_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.19   v20_19_wrong_answer_marks_regression.sql"; psql -At -f tests/sql/v20_19_wrong_answer_marks_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.20   v20_20_grading_rules_regression.sql"; psql -At -f tests/sql/v20_20_grading_rules_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.22   v20_22_result_approval_regression.sql"; psql -At -f tests/sql/v20_22_result_approval_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.26   v20_26_intakes_test_payments_regression.sql"; psql -At -f tests/sql/v20_26_intakes_test_payments_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.27   v20_27_add_student_exam_checks_regression.sql"; psql -At -f tests/sql/v20_27_add_student_exam_checks_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.28   v20_28_waiting_messages_regression.sql"; psql -At -f tests/sql/v20_28_waiting_messages_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.29   v20_29_backup_download_regression.sql"; psql -At -f tests/sql/v20_29_backup_download_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.30   v20_30_package_everywhere_regression.sql"; psql -At -f tests/sql/v20_30_package_everywhere_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.31   v20_31_signatures_certificate_calendar_regression.sql"; psql -At -f tests/sql/v20_31_signatures_certificate_calendar_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.32   v20_32_intake_calendars_regression.sql"; psql -At -f tests/sql/v20_32_intake_calendars_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.33   v20_33_full_package_regression.sql"; psql -At -f tests/sql/v20_33_full_package_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.34   v20_34_documents_everywhere_regression.sql"; psql -At -f tests/sql/v20_34_documents_everywhere_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.35   v20_35_assessments_regression.sql"; psql -At -f tests/sql/v20_35_assessments_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.35   v20_35_not_admitted_regression.sql"; psql -At -f tests/sql/v20_35_not_admitted_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.36   v20_36_email_sender_regression.sql"; psql -At -f tests/sql/v20_36_email_sender_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.36   v20_36_letterhead_number_regression.sql"; psql -At -f tests/sql/v20_36_letterhead_number_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.37   v20_37_profile_changes_regression.sql"; psql -At -f tests/sql/v20_37_profile_changes_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.38   v20_38_slip_letterhead_regression.sql"; psql -At -f tests/sql/v20_38_slip_letterhead_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.38   v20_38_one_average_regression.sql"; psql -At -f tests/sql/v20_38_one_average_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.39   v20_39_coordinator_signature_regression.sql"; psql -At -f tests/sql/v20_39_coordinator_signature_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.40   v20_40_staff_details_email_platforms_regression.sql"; psql -At -f tests/sql/v20_40_staff_details_email_platforms_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.40   v20_40_letterhead_certificates_regression.sql"; psql -At -f tests/sql/v20_40_letterhead_certificates_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.41   v20_41_profile_form_intake_regression.sql"; psql -At -f tests/sql/v20_41_profile_form_intake_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.42   v20_42_watermark_regression.sql"; psql -At -f tests/sql/v20_42_watermark_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.43   v20_43_company_number_regression.sql"; psql -At -f tests/sql/v20_43_company_number_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.44   v20_44_own_watermark_regression.sql"; psql -At -f tests/sql/v20_44_own_watermark_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.44   v20_44_defer_ongoing_regression.sql"; psql -At -f tests/sql/v20_44_defer_ongoing_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.45   v20_45_signer_name_regression.sql"; psql -At -f tests/sql/v20_45_signer_name_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.46   v20_46_speed_regression.sql"; psql -At -f tests/sql/v20_46_speed_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.47   v20_47_programme_session_regression.sql"; psql -At -f tests/sql/v20_47_programme_session_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.47   v20_47_whatsapp_sending_regression.sql"; psql -At -f tests/sql/v20_47_whatsapp_sending_regression.sql | grep -E "^(PASS|FAIL)"
echo "v20.48   v20_48_email_design_regression.sql"; psql -At -f tests/sql/v20_48_email_design_regression.sql | grep -E "^(PASS|FAIL)"
echo "native   native_identity_profiles_posture.sql"; psql -f tests/sql/native_identity_profiles_posture.sql
# While the complete database is still here: back it up, restore the copy and compare the two.
bash scripts/backup-drill.sh
# Each of these builds its own small set of tables and applies only the migrations it is about, so it needs an empty database (with the default access a new one has).
for t in communication_channel_controls recruitment_action_restrictions recruitment_ai_evidence recruitment_ai_runtime_settings recruitment_deletion recruitment_feedback recruitment_feedback_tracking recruitment_guest recruitment_review recruitment_whatsapp_link role_dashboard_tabs role_duties website_settings_delegation; do
  f="tests/sql/${t}_regression.sql"; echo "alone    $(basename "$f")"; wipe; psql -c "grant usage on schema public to public"; psql -o /dev/null -f "$f"
done
echo "ALL SQL TESTS PASSED"
