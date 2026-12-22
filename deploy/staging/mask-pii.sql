-- ============================================================================
-- mask-pii.sql: replace personal data in the TTII TEST database with fakes.
--
-- Run ONLY through deploy/staging/refresh-db.sh, which first sets:
--   @mask_salt      random per run (fakes can't be reversed by hashing guesses)
--   @unusable_hash  bcrypt hash of a random secret that is thrown away
--
-- Fakes are deterministic within one run: the same real phone/email always
-- becomes the same fake, so a user, their application and their payments still
-- match. Free text (remarks, notes, chat) becomes '[masked]'. Personal documents
-- (photos, signatures, ID/PAN scans, receipts, certificates) are unlinked.
-- Login sessions, reset tokens and the auth audit log are never copied.
-- ============================================================================

DELIMITER //

BEGIN NOT ATOMIC
  IF DATABASE() IS NULL OR DATABASE() <> 'lms_ttii_staging' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Refusing: mask-pii.sql only runs on lms_ttii_staging';
  END IF;
  IF @mask_salt IS NULL OR LENGTH(@mask_salt) < 16 OR @unusable_hash IS NULL OR @unusable_hash NOT LIKE '$2%' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Refusing: @mask_salt / @unusable_hash are not set';
  END IF;
END //

DROP FUNCTION IF EXISTS ttii_mask_phone //
CREATE FUNCTION ttii_mask_phone(v VARCHAR(255), salt VARCHAR(64)) RETURNS VARCHAR(255) DETERMINISTIC
BEGIN
  DECLARE d VARCHAR(255);
  IF v IS NULL OR TRIM(v) = '' THEN RETURN v; END IF;
  SET d = RIGHT(REGEXP_REPLACE(v, '[^0-9]', ''), 10);
  IF d = '' THEN RETURN v; END IF;
  RETURN CONCAT('9', LPAD(CONV(SUBSTRING(SHA2(CONCAT(salt, d), 256), 1, 8), 16, 10) MOD 1000000000, 9, '0'));
END //

DROP FUNCTION IF EXISTS ttii_mask_email //
CREATE FUNCTION ttii_mask_email(v VARCHAR(255), salt VARCHAR(64)) RETURNS VARCHAR(255) DETERMINISTIC
BEGIN
  IF v IS NULL OR TRIM(v) = '' THEN RETURN v; END IF;
  RETURN CONCAT('u', SUBSTRING(SHA2(CONCAT(salt, LOWER(TRIM(v))), 256), 1, 12), '@example.invalid');
END //

DROP FUNCTION IF EXISTS ttii_mask_code //
CREATE FUNCTION ttii_mask_code(prefix VARCHAR(8), v VARCHAR(255), salt VARCHAR(64)) RETURNS VARCHAR(255) DETERMINISTIC
BEGIN
  IF v IS NULL OR TRIM(v) = '' THEN RETURN v; END IF;
  RETURN CONCAT(prefix, UPPER(SUBSTRING(SHA2(CONCAT(salt, prefix, TRIM(v)), 256), 1, 10)));
END //

-- Non-empty text -> '[masked]'.
DROP FUNCTION IF EXISTS ttii_mask_text //
CREATE FUNCTION ttii_mask_text(v LONGTEXT) RETURNS LONGTEXT DETERMINISTIC
BEGIN
  IF v IS NULL OR TRIM(v) = '' THEN RETURN v; END IF;
  RETURN '[masked]';
END //

-- Non-empty text -> the given fake.
DROP FUNCTION IF EXISTS ttii_as //
CREATE FUNCTION ttii_as(v LONGTEXT, fake VARCHAR(255)) RETURNS LONGTEXT DETERMINISTIC
BEGIN
  IF v IS NULL OR TRIM(v) = '' THEN RETURN v; END IF;
  RETURN fake;
END //

-- Any text -> '' (unlinks documents/photos; also fine for NOT NULL columns). NULL stays NULL.
DROP FUNCTION IF EXISTS ttii_blank //
CREATE FUNCTION ttii_blank(v LONGTEXT) RETURNS LONGTEXT DETERMINISTIC
BEGIN
  IF v IS NULL THEN RETURN NULL; END IF;
  RETURN '';
END //

DELIMITER ;

-- People: every login (staff, students, instructors, centres, associates) ------
UPDATE users u LEFT JOIN role r ON r.id = u.role_id SET
  u.name               = CONCAT(COALESCE(NULLIF(TRIM(r.name), ''), 'User'), ' ', u.id),
  u.phone              = ttii_mask_phone(u.phone, @mask_salt),
  u.whatsapp_phone     = ttii_mask_phone(u.whatsapp_phone, @mask_salt),
  u.whatsapp           = ttii_mask_phone(u.whatsapp, @mask_salt),
  u.email              = ttii_mask_email(u.email, @mask_salt),
  u.user_email         = ttii_mask_email(u.user_email, @mask_salt),
  u.username           = CASE WHEN u.username IS NULL OR TRIM(u.username) = '' THEN u.username ELSE CONCAT('user', u.id) END,
  u.password           = CASE WHEN u.password IS NULL OR u.password = '' THEN u.password ELSE @unusable_hash END,
  u.otp                = NULL,
  u.verification_code  = NULL,
  u.device_id          = NULL,
  u.notification_token = NULL,
  u.dynamic_link       = ttii_blank(u.dynamic_link),
  u.dob                = CASE WHEN u.dob IS NULL THEN NULL ELSE MAKEDATE(YEAR(u.dob), 1) END,
  u.pin_code           = ttii_as(u.pin_code, '000000'),
  u.place              = ttii_as(u.place, 'Test place'),
  u.lead_note          = ttii_mask_text(u.lead_note),
  u.biography          = ttii_mask_text(u.biography),
  u.zoom_id            = NULL,
  u.zoom_password      = NULL,
  u.image              = ttii_blank(u.image),
  u.profile_picture    = ttii_blank(u.profile_picture);

UPDATE user_details SET
  date_of_birth         = CASE WHEN date_of_birth IS NULL THEN NULL ELSE MAKEDATE(YEAR(date_of_birth), 1) END,
  marital_status        = ttii_blank(marital_status),
  aadhar_no             = ttii_blank(aadhar_no),
  passport_no           = ttii_blank(passport_no),
  address               = ttii_as(address, 'Test address'),
  native_address        = ttii_as(native_address, 'Test address'),
  father_name           = ttii_as(father_name, 'Parent'),
  mother_name           = ttii_as(mother_name, 'Parent'),
  guardian_name         = ttii_as(guardian_name, 'Guardian'),
  second_phone          = ttii_mask_phone(second_phone, @mask_salt),
  whatsapp_no           = 0,
  emergency_name        = ttii_as(emergency_name, 'Emergency contact'),
  emergency_phone       = ttii_mask_phone(emergency_phone, @mask_salt),
  learning_disabilities = ttii_blank(learning_disabilities),
  accessibility_needs   = ttii_blank(accessibility_needs),
  previous_school       = ttii_mask_text(previous_school),
  organization_name     = ttii_mask_text(organization_name),
  teaching_experience   = ttii_mask_text(teaching_experience),
  designation           = ttii_mask_text(designation);

UPDATE students SET
  dob = CASE WHEN dob IS NULL THEN NULL ELSE MAKEDATE(YEAR(dob), 1) END,
  address = ttii_as(address, 'Test address'),
  second_phone = ttii_mask_phone(second_phone, @mask_salt),
  whatsapp_no = ttii_mask_phone(whatsapp_no, @mask_salt),
  scholarshipDetails = ttii_mask_text(scholarshipDetails);

-- Admissions --------------------------------------------------------------------
UPDATE applications SET
  name                  = CONCAT('Applicant ', id),
  phone                 = ttii_mask_phone(phone, @mask_salt),
  user_email            = ttii_mask_email(user_email, @mask_salt),
  email                 = ttii_mask_email(email, @mask_salt),
  whatsapp              = ttii_mask_phone(whatsapp, @mask_salt),
  username              = CASE WHEN username IS NULL OR TRIM(username) = '' THEN username ELSE CONCAT('applicant', id) END,
  password              = CASE WHEN password IS NULL OR password = '' THEN password ELSE @unusable_hash END,
  dob                   = CASE WHEN dob IS NULL THEN NULL ELSE MAKEDATE(YEAR(dob), 1) END,
  date_of_birth         = CASE WHEN date_of_birth IS NULL THEN NULL ELSE MAKEDATE(YEAR(date_of_birth), 1) END,
  image                 = ttii_blank(image),
  marital_status        = ttii_blank(marital_status),
  aadhar_no             = ttii_blank(aadhar_no),
  passport_no           = ttii_blank(passport_no),
  address               = ttii_as(address, 'Test address'),
  native_address        = ttii_as(native_address, 'Test address'),
  father_name           = ttii_as(father_name, 'Parent'),
  mother_name           = ttii_as(mother_name, 'Parent'),
  guardian_name         = ttii_as(guardian_name, 'Guardian'),
  second_phone          = ttii_mask_phone(second_phone, @mask_salt),
  emergency_name        = ttii_as(emergency_name, 'Emergency contact'),
  emergency_phone       = ttii_mask_phone(emergency_phone, @mask_salt),
  learning_disabilities = ttii_blank(learning_disabilities),
  accessibility_needs   = ttii_blank(accessibility_needs),
  previous_school       = ttii_mask_text(previous_school),
  organization_name     = ttii_mask_text(organization_name),
  teaching_experience   = ttii_mask_text(teaching_experience),
  designation           = ttii_mask_text(designation),
  biography             = ttii_mask_text(biography),
  current_occupation    = ttii_mask_text(current_occupation),
  payment_link_url      = ttii_blank(payment_link_url),
  payment_link_id       = ttii_blank(payment_link_id),
  signature_data        = ttii_blank(signature_data),
  rejection_reason      = ttii_mask_text(rejection_reason),
  verification          = NULL;
UPDATE application_events SET description = ttii_mask_text(description), metadata = ttii_as(metadata, '{}');
-- draft_data is the applicant's half-filled form (names, emails, phones): emptied.
UPDATE application_form_tokens SET token = SHA2(CONCAT(@mask_salt, id, token), 256), draft_data = ttii_as(draft_data, '{}');
UPDATE application_education_pathway SET qualification = ttii_mask_text(qualification);

-- Centres and associates ------------------------------------------------------------
UPDATE centres SET
  address                    = ttii_as(address, 'Test address'),
  contact_person             = ttii_as(contact_person, CONCAT('Contact ', id)),
  contact_person_designation = ttii_mask_text(contact_person_designation),
  phone                      = ttii_mask_phone(phone, @mask_salt),
  whatsapp                   = ttii_mask_phone(whatsapp, @mask_salt),
  secondary_phone            = ttii_mask_phone(secondary_phone, @mask_salt),
  email                      = ttii_mask_email(email, @mask_salt),
  password                   = CASE WHEN password IS NULL OR password = '' THEN password ELSE @unusable_hash END,
  registraion_certificate    = ttii_blank(registraion_certificate),
  affiliation_document       = ttii_blank(affiliation_document);
UPDATE centre_kyc SET
  legal_entity_name   = ttii_as(legal_entity_name, CONCAT('Centre entity ', centre_id)),
  city                = ttii_as(city, 'Test city'),
  pincode             = ttii_as(pincode, '000000'),
  gstin               = ttii_as(gstin, '00AAAAA0000A1Z0'),
  pan                 = ttii_as(pan, 'AAAAA0000A'),
  pan_doc             = ttii_blank(pan_doc),
  id_doc              = ttii_blank(id_doc),
  bank_account_name   = ttii_as(bank_account_name, 'Test account'),
  bank_account_number = ttii_as(bank_account_number, '000000000000'),
  bank_ifsc           = ttii_as(bank_ifsc, 'TEST0000000'),
  bank_name           = ttii_as(bank_name, 'Test bank'),
  bank_branch         = ttii_as(bank_branch, 'Test branch');
UPDATE centre_fund_requests SET transaction_receipt = ttii_blank(transaction_receipt),
  attachment_file = ttii_blank(attachment_file), description = ttii_mask_text(description);
UPDATE centre_onboarding SET centre_name = ttii_as(centre_name, CONCAT('Centre ', id)),
  contact_name = ttii_as(contact_name, CONCAT('Contact ', id)), mobile = ttii_mask_phone(mobile, @mask_salt),
  email = ttii_mask_email(email, @mask_salt), notes = ttii_mask_text(notes), remarks = ttii_mask_text(remarks),
  reject_reason = ttii_mask_text(reject_reason), link_token_hash = NULL;
UPDATE centre_onboarding_events SET message = ttii_mask_text(message);
UPDATE centre_agreements SET notes = ttii_mask_text(notes);
UPDATE centre_affiliation_certificates SET revoke_reason = ttii_mask_text(revoke_reason);
UPDATE associate_communications SET message = ttii_mask_text(message);

-- Money ---------------------------------------------------------------------------
UPDATE student_payments SET reference_number = ttii_mask_code('REF', reference_number, @mask_salt),
  receipt_url = ttii_blank(receipt_url);
UPDATE payment_info SET user_phone = ttii_mask_phone(user_phone, @mask_salt),
  user_email = ttii_mask_email(user_email, @mask_salt), razorpay_signature = ttii_blank(razorpay_signature),
  note = ttii_mask_text(note);
UPDATE create_order SET user_phone = ttii_mask_phone(user_phone, @mask_salt),
  user_email = ttii_mask_email(user_email, @mask_salt), notes = ttii_mask_text(notes);
UPDATE event_register_payment_info SET razorpay_signature = ttii_blank(razorpay_signature), note = ttii_mask_text(note);
UPDATE wallet_transactions SET remarks = ttii_mask_text(remarks);

-- Documents students uploaded about themselves -------------------------------------
UPDATE student_document SET file = ttii_blank(file);
UPDATE qualification SET certificate = ttii_blank(certificate);

-- Live classes: no real meeting links, passwords or recordings ------------------------
UPDATE course SET zoom_password = ttii_blank(zoom_password);
UPDATE live_class SET host_email = ttii_mask_email(host_email, @mask_salt), password = ttii_blank(password),
  join_url = ttii_blank(join_url), recording_url = ttii_blank(recording_url),
  recording_storage_key = ttii_blank(recording_storage_key), zoom_id = ttii_blank(zoom_id);
UPDATE live_class_attendance SET email = ttii_mask_email(email, @mask_salt),
  display_name = ttii_as(display_name, CONCAT('Attendee ', id));
UPDATE live_settings SET meeting_password = ttii_blank(meeting_password), api_client_id = ttii_blank(api_client_id),
  api_client_secret = ttii_blank(api_client_secret);
UPDATE zoom_settings SET zak_token = ttii_blank(zak_token);
UPDATE teams_meeting_hosts SET teams_email = ttii_mask_email(teams_email, @mask_salt),
  display_name = ttii_as(display_name, CONCAT('Host ', id)), last_error = ttii_mask_text(last_error);

-- Credentials (certificates) ----------------------------------------------------------
UPDATE credential_documents SET printed_name = ttii_as(printed_name, CONCAT('Learner ', id)),
  revoke_reason = ttii_mask_text(revoke_reason);
UPDATE credential_learner_state SET printed_name = ttii_as(printed_name, 'Learner'),
  address = ttii_as(address, 'Test address'), override_reason = ttii_mask_text(override_reason);
UPDATE credential_dispatch_batches SET address = ttii_as(address, 'Test address');
UPDATE credential_delivery_items SET received_by_name = ttii_as(received_by_name, 'Receiver'), remarks = ttii_mask_text(remarks);
UPDATE credential_delivery_events SET reason = ttii_mask_text(reason);
UPDATE credential_document_events SET reason = ttii_mask_text(reason);
UPDATE credential_eligibility_events SET reason = ttii_mask_text(reason);
UPDATE credential_holds SET reason = ttii_mask_text(reason), remarks = ttii_mask_text(remarks);
UPDATE credential_scans SET ip = ttii_as(ip, '0.0.0.0'), device = ttii_blank(device), city = ttii_as(city, 'Test city');
UPDATE credential_scan_alerts SET note = ttii_mask_text(note);

-- Free text written by people -----------------------------------------------------------
UPDATE assignment_submissions SET remarks = ttii_mask_text(remarks);
UPDATE review SET review = ttii_mask_text(review);
UPDATE credential_notifications SET body = ttii_mask_text(body);
UPDATE support_chat SET message = ttii_mask_text(message);
UPDATE feed_comments SET comment = ttii_mask_text(comment);
UPDATE message SET message = ttii_mask_text(message), message_file = ttii_blank(message_file);
UPDATE flag SET message = ttii_mask_text(message);
UPDATE flag_lesson SET message = ttii_mask_text(message);

-- Forms from the public website (usually empty) -------------------------------------------
UPDATE contact_form SET name = ttii_as(name, 'Visitor'), email = ttii_mask_email(email, @mask_salt),
  phone = ttii_mask_phone(phone, @mask_salt), address = ttii_as(address, 'Test address'), remarks = ttii_mask_text(remarks);
UPDATE enquiry SET name = ttii_as(name, 'Visitor'), email = ttii_mask_email(email, @mask_salt),
  phone = ttii_mask_phone(phone, @mask_salt), address = ttii_as(address, 'Test address'), remarks = ttii_mask_text(remarks);
UPDATE enquiry_form SET first_name = ttii_as(first_name, 'Visitor'), last_name = ttii_as(last_name, 'Test'),
  email_id = ttii_mask_email(email_id, @mask_salt), phone = ttii_mask_phone(phone, @mask_salt),
  whatsapp = ttii_mask_phone(whatsapp, @mask_salt);
UPDATE event_registration SET name = ttii_as(name, 'Visitor'), phone = ttii_mask_phone(phone, @mask_salt),
  email = ttii_mask_email(email, @mask_salt);
UPDATE google_form_registration SET full_name = ttii_as(full_name, 'Visitor'),
  phone_number = ttii_mask_phone(phone_number, @mask_salt), email = ttii_mask_email(email, @mask_salt);
UPDATE refer_a_friend SET name = ttii_as(name, 'Friend'), phone = ttii_mask_phone(phone, @mask_salt);

-- Keys and passwords kept in the settings table (the new API reads its keys from .env) ----
UPDATE settings SET value = '' WHERE `key` IN ('purchase_code', 'paypal', 'stripe_keys', 'youtube_api_key',
  'vimeo_api_key', 'vimeo_access_token', 'vimeo_access_token_2', 'smtp_user', 'smtp_pass', 'zoom_api_key',
  'zoom_secret_key', 'zoom_password', 'razorpay_api_key', 'razorpay_api_secret_key', 'notification_key',
  'openai_api_key');

DROP FUNCTION IF EXISTS ttii_mask_phone;
DROP FUNCTION IF EXISTS ttii_mask_email;
DROP FUNCTION IF EXISTS ttii_mask_code;
DROP FUNCTION IF EXISTS ttii_mask_text;
DROP FUNCTION IF EXISTS ttii_as;
DROP FUNCTION IF EXISTS ttii_blank;
