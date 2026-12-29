#!/usr/bin/env python3
import base64
import grp
import os
import pathlib
import sys
import tempfile


values = sys.stdin.buffer.read().split(b"\0")
if len(values) != 3:
    raise SystemExit("Expected SMTP password, Midtrans server key, and production-mode flag.")

smtp_password, midtrans_key, midtrans_is_production = (value.decode("utf-8") for value in values)
if not smtp_password:
    raise SystemExit("Gmail SMTP App Password is required.")
if midtrans_is_production not in {"true", "false"}:
    raise SystemExit("Midtrans production mode must be true or false.")

settings = {
    "GMAIL_SMTP_APP_PASSWORD_BASE64": base64.b64encode(smtp_password.encode()).decode("ascii"),
    "MIDTRANS_SERVER_KEY_BASE64": base64.b64encode(midtrans_key.encode()).decode("ascii"),
    "MIDTRANS_IS_PRODUCTION": midtrans_is_production,
}
contents = "".join(f"{key}={value}\n" for key, value in settings.items())
destination = pathlib.Path("/etc/setia-live-functions-secrets.env")
group_id = grp.getgrnam("setia-live").gr_gid

with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=destination.parent, delete=False) as file:
    temporary_path = pathlib.Path(file.name)
    file.write(contents)

try:
    os.chown(temporary_path, 0, group_id)
    os.chmod(temporary_path, 0o640)
    os.replace(temporary_path, destination)
finally:
    temporary_path.unlink(missing_ok=True)
