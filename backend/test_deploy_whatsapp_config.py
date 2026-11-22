import os

import pytest

from backend.deploy_whatsapp_config import configuration_values, update_env_contents, write_env_file


def whatsapp_fields(**overrides):
    values = {
        "META_WHATSAPP_ACCESS_TOKEN": "EAAtest-access-token",
        "META_WHATSAPP_PHONE_NUMBER_ID": "123456789012345",
        "META_WHATSAPP_API_VERSION": "",
        "META_WHATSAPP_TEMPLATE_NAME": "nuansa_invitation",
        "META_WHATSAPP_TEMPLATE_LANGUAGE": "",
        "META_WHATSAPP_WEBHOOK_VERIFY_TOKEN": "verify-token",
        "META_WHATSAPP_APP_SECRET": "app-secret",
        "PUBLIC_APP_URL": "https://invite.auroramedia.online",
    }
    values.update(overrides)
    return list(values.values())


def test_missing_access_token_skips_whatsapp_configuration():
    fields = whatsapp_fields(META_WHATSAPP_ACCESS_TOKEN="")

    assert configuration_values(fields) is None


def test_whatsapp_configuration_applies_default_version_and_language():
    values = configuration_values(whatsapp_fields())

    assert values["META_WHATSAPP_API_VERSION"] == "v23.0"
    assert values["META_WHATSAPP_TEMPLATE_LANGUAGE"] == "id"
    assert values["PUBLIC_APP_URL"] == "https://invite.auroramedia.online"


def test_update_env_contents_preserves_other_settings_and_removes_duplicate_values():
    values = configuration_values(whatsapp_fields())
    contents = (
        "MONGO_URL=mongodb://localhost:27018\n"
        "META_WHATSAPP_ACCESS_TOKEN=old-token\n"
        "META_WHATSAPP_ACCESS_TOKEN=duplicate-token\n"
        "KEEP=value\n"
    )

    updated = update_env_contents(contents, values)

    assert updated.count("META_WHATSAPP_ACCESS_TOKEN=") == 1
    assert "META_WHATSAPP_ACCESS_TOKEN='EAAtest-access-token'" in updated
    assert "META_WHATSAPP_API_VERSION='v23.0'" in updated
    assert "MONGO_URL=mongodb://localhost:27018\n" in updated
    assert "KEEP=value\n" in updated


def test_update_env_contents_quotes_values_and_removes_unconfigured_webhook_secrets():
    values = configuration_values(whatsapp_fields(
        META_WHATSAPP_WEBHOOK_VERIFY_TOKEN="",
        META_WHATSAPP_APP_SECRET="",
    ))
    contents = (
        "META_WHATSAPP_WEBHOOK_VERIFY_TOKEN=old-token\n"
        "META_WHATSAPP_APP_SECRET=old-secret\n"
    )

    updated = update_env_contents(contents, values)

    assert "META_WHATSAPP_WEBHOOK_VERIFY_TOKEN=" not in updated
    assert "META_WHATSAPP_APP_SECRET=" not in updated


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("META_WHATSAPP_PHONE_NUMBER_ID", "phone-id"),
        ("META_WHATSAPP_API_VERSION", "latest"),
        ("META_WHATSAPP_TEMPLATE_NAME", "Template Name"),
        ("META_WHATSAPP_TEMPLATE_LANGUAGE", "English"),
        ("PUBLIC_APP_URL", "http://invite.auroramedia.online"),
        ("META_WHATSAPP_ACCESS_TOKEN", "token\nPUBLIC_APP_URL=https://example.com"),
    ],
)
def test_configuration_rejects_invalid_values(field, value):
    with pytest.raises(ValueError):
        configuration_values(whatsapp_fields(**{field: value}))


def test_write_env_file_creates_a_private_file(tmp_path):
    env_file = tmp_path / ".env"

    write_env_file(env_file, configuration_values(whatsapp_fields()))

    assert "META_WHATSAPP_ACCESS_TOKEN='EAAtest-access-token'\n" in env_file.read_text(encoding="utf-8")
    if os.name == "posix":
        assert env_file.stat().st_mode & 0o777 == 0o600
