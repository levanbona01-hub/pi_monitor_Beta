-- Security and system notification templates. Additive; no existing notification or delivery rows are changed.
INSERT OR IGNORE INTO pi_notification_templates
  (template_key,channel,version,title_template,body_template,variables_json,is_active)
VALUES
  ('security.alert','telegram',1,'Cảnh báo bảo mật','{{notification_body}}','["notification_body"]',1),
  ('system.announcement','telegram',1,'Thông báo hệ thống','{{notification_body}}','["notification_body"]',1);
