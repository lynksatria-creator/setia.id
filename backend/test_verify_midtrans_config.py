from backend.verify_midtrans_config import select_midtrans_mode


class FakeResponse:
    def __init__(self, status):
        self.status = status

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return None


def mode_probe(sandbox_status, production_status):
    statuses = {
        "https://api.sandbox.midtrans.com": sandbox_status,
        "https://api.midtrans.com": production_status,
    }

    def opener(request, timeout):
        assert timeout == 15
        assert request.get_method() == "GET"
        assert request.get_header("Authorization").startswith("Basic ")
        base_url = next(
            base_url
            for base_url in statuses
            if request.full_url.startswith(base_url)
        )
        return FakeResponse(statuses[base_url])

    return opener


def test_selects_production_when_key_is_rejected_by_sandbox(capsys):
    mode = select_midtrans_mode(
        "Mid-server-test",
        "true",
        mode_probe(sandbox_status=401, production_status=404),
    )

    assert mode == "false"
    assert "authenticated in Production" in capsys.readouterr().err


def test_keeps_preferred_mode_when_both_environments_accept_key():
    mode = select_midtrans_mode(
        "Mid-server-test",
        "true",
        mode_probe(sandbox_status=404, production_status=404),
    )

    assert mode == "true"


def test_rejects_key_that_fails_authentication_in_both_environments():
    try:
        select_midtrans_mode(
            "not-a-server-key",
            "true",
            mode_probe(sandbox_status=401, production_status=401),
        )
    except ValueError as error:
        assert "active Server Key, not a Client Key" in str(error)
    else:
        raise AssertionError("Expected rejected credentials to fail validation.")
