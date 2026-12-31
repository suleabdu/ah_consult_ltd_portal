#!/usr/bin/env bash
# Deploys every function. Run from the PROJECT ROOT after:  supabase login  and  supabase link --project-ref YOUR_REF
for f in admin-bulk-import admin-create-user auth-email create-application cancel-application submit-application admin-register admin-delete admin-settings verify-payment payment-webhook upperlink-webhook communication-worker document-issue student-document document-branding document-verify admin-communications whatsapp-webhook staff-invite recruitment-apply recruitment-delete recruitment-ai-evidence ai-suggest exam-portal; do
  echo; echo "=== Deploying $f ==="
  case "$f" in communication-worker|auth-email|admin-bulk-import|admin-create-user|admin-register|payment-webhook|upperlink-webhook|document-verify|document-branding|admin-communications|whatsapp-webhook|staff-invite|recruitment-apply|recruitment-delete|recruitment-ai-evidence|ai-suggest|exam-portal) flag="--no-verify-jwt";; *) flag="";; esac
  supabase functions deploy "$f" $flag || { echo "FAILED on $f. If it mentions Docker, start Docker Desktop (or update the CLI and add --use-api). Fix it and run again."; exit 1; }
done
echo; echo "All functions deployed."
