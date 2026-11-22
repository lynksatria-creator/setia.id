import os
import re
import stat
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlparse


ENV_FILE = Path("/opt/auroramedia-api/app/.env")
CONFIG_KEY_PATTERN = re.compile(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=")
API_VERSION_PATTERN = re.compile(r"v[0-9]+\.[0-9]+")
PHONE_NUMBER_ID_PATTERN = re.compile(r"[0-9]+")
TEMPLATE_NAME_PATTERN = re.compile(r"[a-z0-9_]+")
TEMPLATE_LANGUAGE_PATTERN = re.compile(r"[a-z]{2}(?:_[A-Z]{2})?")
CONFIG_KEYS = (
    "META_WHATSAPP_ACCESS_TOKEN",
    "META_WHATSAPP_PHONE_NUMBER_ID",
    "META_WHATSAPP_API_VERSION",
    "META_WHATSAPP_TEMPLATE_NAME",
    "META_WHATSAPP_TEMPLATE_LANGUAGE",
    "META_WHATSAPP_WEBHOOK_VERIFY_TOKEN",
    "META_WHATSAPP_APP_SECRET",
    "PUBLIC_APP_URL",
)


def api_service_owner():
    import grp
    import pwd

    user_result = subprocess.run(
        ["systemctl", "show", "auroramedia-api.service", "--property=User", "--value"],
        capture_output=True,
        text=True,
        check=False,
    )
    group_result = subprocess.run(
        ["systemctl", "show", "auroramedia-api.service", "--property=Group", "--value"],
        capture_output=True,
        text=True,
        check=False,
    )
    if user_result.returncode != 0 or group_result.returncode != 0:
        raise SystemExit("Could not determine the API service account for the WhatsApp environment file.")

    username = user_result.stdout.strip() or "root"
    try:
        account = pwd.getpwnam(username)
        group_name = group_result.stdout.strip()
        group_id = grp.getgrnam(group_name).gr_gid if group_name else account.pw_gid
    except KeyError:
        raise SystemExit("Could not resolve the API service account for the WhatsApp environment file.") from None
    return account.pw_uid, group_id


def dotenv_value(value):
    if any(character in value for character in ("\0", "\r", "\n")):
        raise ValueError("Meta WhatsApp settings cannot contain line breaks or null characters.")
    return "'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'"


def configuration_values(fields):
    if len(fields) != len(CONFIG_KEYS):
        raise ValueError("Expected the WhatsApp configuration fields through standard input.")

    values = dict(zip(CONFIG_KEYS, fields))
    for key, value in values.items():
        if not isinstance(value, str):
            raise ValueError("Meta WhatsApp settings must be valid text.")
        values[key] = value.strip()
        dotenv_value(values[key])

    if not values["META_WHATSAPP_ACCESS_TOKEN"]:
        return None

    if values["META_WHATSAPP_PHONE_NUMBER_ID"] and not PHONE_NUMBER_ID_PATTERN.fullmatch(
        values["META_WHATSAPP_PHONE_NUMBER_ID"]
    ):
        raise ValueError("META_WHATSAPP_PHONE_NUMBER_ID must contain only digits.")
    if values["META_WHATSAPP_API_VERSION"] and not API_VERSION_PATTERN.fullmatch(
        values["META_WHATSAPP_API_VERSION"]
    ):
        raise ValueError("META_WHATSAPP_API_VERSION must use the format vNN.N.")
    if values["META_WHATSAPP_TEMPLATE_NAME"] and not TEMPLATE_NAME_PATTERN.fullmatch(
        values["META_WHATSAPP_TEMPLATE_NAME"]
    ):
        raise ValueError("META_WHATSAPP_TEMPLATE_NAME must use lowercase letters, digits, or underscores.")
    if values["META_WHATSAPP_TEMPLATE_LANGUAGE"] and not TEMPLATE_LANGUAGE_PATTERN.fullmatch(
        values["META_WHATSAPP_TEMPLATE_LANGUAGE"]
    ):
        raise ValueError("META_WHATSAPP_TEMPLATE_LANGUAGE must use a supported locale code such as id or en_US.")

    values["META_WHATSAPP_API_VERSION"] = values["META_WHATSAPP_API_VERSION"] or "v23.0"
    values["META_WHATSAPP_TEMPLATE_LANGUAGE"] = values["META_WHATSAPP_TEMPLATE_LANGUAGE"] or "id"
    public_url = urlparse(values["PUBLIC_APP_URL"])
    if public_url.scheme != "https" or not public_url.netloc:
        raise ValueError("The WhatsApp public invitation URL must use HTTPS.")
    return values


def update_env_contents(contents, values):
    found = set()
    updated = []
    for line in contents.splitlines():
        match = CONFIG_KEY_PATTERN.match(line)
        key = match.group(1) if match else None
        if key not in values:
            updated.append(line)
        elif key not in found:
            if values[key]:
                updated.append(f"{key}={dotenv_value(values[key])}")
            found.add(key)

    for key, value in values.items():
        if key not in found and value:
            updated.append(f"{key}={dotenv_value(value)}")

    return "\n".join(updated) + "\n"


def write_env_file(path, values, owner=None):
    path = Path(path)
    if not path.parent.is_dir():
        raise SystemExit("API environment directory does not exist.")
    if path.is_symlink():
        raise SystemExit("Refusing to replace a symlinked API environment file.")

    try:
        contents = path.read_text(encoding="utf-8") if path.exists() else ""
        updated = update_env_contents(contents, values)
    except (OSError, ValueError) as error:
        raise SystemExit(str(error)) from None

    descriptor, temporary_path = tempfile.mkstemp(prefix=".whatsapp-", dir=path.parent)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8", newline="\n") as temporary_file:
            temporary_file.write(updated)
        if owner is not None:
            os.chown(temporary_path, *owner)
        os.chmod(temporary_path, stat.S_IRUSR | stat.S_IWUSR)
        os.replace(temporary_path, path)
    finally:
        if os.path.exists(temporary_path):
            os.unlink(temporary_path)


def main():
    fields = sys.stdin.buffer.read().split(b"\0")
    try:
        decoded_fields = [field.decode("utf-8") for field in fields]
        values = configuration_values(decoded_fields)
    except (UnicodeDecodeError, ValueError) as error:
        raise SystemExit(str(error)) from None

    if values is None:
        print("Meta WhatsApp Cloud API token is not configured in GitHub Actions; server settings were left unchanged.")
        return

    write_env_file(ENV_FILE, values, api_service_owner())
    print("Meta WhatsApp Cloud API configuration was updated without displaying credentials.")


if __name__ == "__main__":
    main()
