import base64
import sys
import uuid
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


MIDTRANS_API_URLS = {
    True: "https://api.sandbox.midtrans.com",
    False: "https://api.midtrans.com",
}


def probe_midtrans_server_key(server_key, is_sandbox, opener=urlopen):
    order_id = f"NI-CONFIG-{uuid.uuid4().hex[:24]}"
    request = Request(f"{MIDTRANS_API_URLS[is_sandbox]}/v2/{order_id}/status")
    credentials = base64.b64encode(f"{server_key}:".encode("utf-8")).decode("ascii")
    request.add_header("Authorization", f"Basic {credentials}")
    request.add_header("Accept", "application/json")
    try:
        with opener(request, timeout=15) as response:
            return response.status
    except HTTPError as error:
        error.close()
        return error.code
    except URLError:
        environment = "Sandbox" if is_sandbox else "Production"
        raise RuntimeError(f"Could not reach the Midtrans {environment} API.") from None


def select_midtrans_mode(server_key, preferred_mode, opener=urlopen):
    if not server_key or server_key != server_key.strip():
        raise ValueError("MIDTRANS_SERVER_KEY cannot be empty or have surrounding whitespace.")
    if preferred_mode not in {"true", "false"}:
        raise ValueError("MIDTRANS_IS_SANDBOX must be true or false.")

    statuses = {}
    for is_sandbox in (True, False):
        try:
            statuses[is_sandbox] = probe_midtrans_server_key(server_key, is_sandbox, opener)
        except RuntimeError:
            statuses[is_sandbox] = None

    for is_sandbox, status in statuses.items():
        environment = "Sandbox" if is_sandbox else "Production"
        result = f"HTTP {status}" if status is not None else "unavailable"
        print(f"Midtrans {environment} authentication probe: {result}", file=sys.stderr)

    accepted_modes = [
        is_sandbox
        for is_sandbox, status in statuses.items()
        if status == 404 or status is not None and 200 <= status < 300
    ]
    if not accepted_modes:
        if None in statuses.values():
            raise RuntimeError("Could not verify the Server Key against both Midtrans environments.")
        raise ValueError(
            "Midtrans rejected the Server Key in both environments. "
            "Check that MIDTRANS_SERVER_KEY is an active Server Key, not a Client Key."
        )

    preferred_sandbox = preferred_mode == "true"
    if preferred_sandbox in accepted_modes:
        return preferred_mode

    detected_mode = accepted_modes[0]
    detected_environment = "Sandbox" if detected_mode else "Production"
    detected_value = "true" if detected_mode else "false"
    print(
        f"Server Key authenticated in {detected_environment}; deploying with "
        f"MIDTRANS_IS_SANDBOX={detected_value}.",
        file=sys.stderr,
    )
    return detected_value


def main():
    fields = sys.stdin.buffer.read().split(b"\0")
    if len(fields) != 2:
        raise SystemExit("Expected the Midtrans Server Key and preferred mode through standard input.")
    try:
        server_key, preferred_mode = (field.decode("utf-8") for field in fields)
        selected_mode = select_midtrans_mode(server_key, preferred_mode)
    except (UnicodeDecodeError, RuntimeError, ValueError) as error:
        raise SystemExit(str(error)) from None
    print(selected_mode)


if __name__ == "__main__":
    main()
