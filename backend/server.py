from contextlib import asynccontextmanager
import asyncio
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from email.message import EmailMessage
from email.policy import SMTP as SMTP_POLICY
from email.utils import formataddr
from html import escape
import hashlib
import hmac
import json
import logging
import os
from pathlib import Path
import re
import secrets
import smtplib
import ssl
import uuid
from typing import Literal

import bcrypt
from bson import BSON
import httpx
import jwt
from dotenv import dotenv_values, load_dotenv
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
from urllib.parse import quote, urlparse


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")
TESTIMONIAL_MEDIA_DIRECTORY = Path(
    os.environ.get("TESTIMONIAL_MEDIA_DIR", ROOT_DIR / "media_uploads")
)
TESTIMONIAL_MEDIA_TYPES = {
    "image": {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
        "image/gif": ".gif",
    },
    "video": {
        "video/mp4": ".mp4",
        "video/webm": ".webm",
        "video/ogg": ".ogv",
    },
}
TESTIMONIAL_MEDIA_MAX_BYTES = {"image": 8 * 1024 * 1024, "video": 15 * 1024 * 1024}


def load_midtrans_env_fallback(env_file: Path):
    for key, value in dotenv_values(env_file).items():
        if (
            key in {"MIDTRANS_SERVER_KEY", "MIDTRANS_IS_SANDBOX"}
            and isinstance(value, str)
            and value.strip()
            and not os.environ.get(key, "").strip()
        ):
            os.environ[key] = value


load_midtrans_env_fallback(ROOT_DIR / ".env")

mongo_url = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
db_name = os.environ.get("DB_NAME", "undangan_id")
MAX_INVITATION_DOCUMENT_SIZE = 15 * 1024 * 1024
DRAFT_TEST_SHARE_LIMIT = 3
DRAFT_TEST_SHARE_TTL = timedelta(hours=24)
GMAIL_SMTP_HOST = "smtp.gmail.com"
GMAIL_SMTP_PORT = 587
GMAIL_SMTP_USERNAME = "nuansainvite.site@gmail.com"
GMAIL_SMTP_FROM_NAME = "Nuansa Invite"
CONTACT_TICKET_RATE_LIMIT = 3
CONTACT_TICKET_RATE_WINDOW = timedelta(hours=1)
ADMIN_PASSWORD_RESET_CODE_LIFETIME = timedelta(minutes=10)
ADMIN_PASSWORD_RESET_RESEND_INTERVAL = timedelta(seconds=60)
ADMIN_PASSWORD_RESET_MAX_ATTEMPTS = 5
_contact_ticket_submissions = {}
_contact_ticket_submissions_lock = asyncio.Lock()


def ensure_invitation_document_size(invitation):
    if len(BSON.encode(invitation)) > MAX_INVITATION_DOCUMENT_SIZE:
        raise HTTPException(
            status_code=413,
            detail="Ukuran data undangan terlalu besar. Batas maksimum 15 MB. Hapus beberapa media lalu coba lagi.",
        )


def normalize_mongo_url(uri: str) -> str:
    parsed = urlparse(uri)
    user_info, separator, host_list = parsed.netloc.rpartition("@")
    hosts = host_list.split(",")
    normalized_hosts = [
        "127.0.0.1" + host[len("localhost"):]
        if host.lower() == "localhost" or host.lower().startswith("localhost:")
        else host
        for host in hosts
    ]
    if normalized_hosts == hosts:
        return uri
    netloc = f"{user_info}{separator}{','.join(normalized_hosts)}"
    return parsed._replace(netloc=netloc).geturl()


client = AsyncIOMotorClient(normalize_mongo_url(mongo_url))
db = client[db_name]


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    client.close()


app = FastAPI(title="Nuansa Invite API", version="0.1.0", lifespan=lifespan)
api_router = APIRouter(prefix="/api")


class StatusCheck(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    client_name: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class StatusCheckCreate(BaseModel):
    client_name: str


class UserRegistration(BaseModel):
    full_name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)

    @field_validator("full_name")
    @classmethod
    def normalize_full_name(cls, value):
        value = value.strip()
        if len(value) < 2:
            raise ValueError("Nama lengkap harus berisi minimal dua karakter.")
        return value

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, value):
        if not re.search(r"[a-z]", value):
            raise ValueError("Kata sandi harus memiliki minimal satu huruf kecil.")
        if not re.search(r"[A-Z]", value):
            raise ValueError("Kata sandi harus memiliki minimal satu huruf besar.")
        if not re.search(r"[0-9]", value):
            raise ValueError("Kata sandi harus memiliki minimal satu angka.")
        return value


class RegistrationCodeVerification(BaseModel):
    email: EmailStr
    code: str = Field(pattern=r"^\d{6}$")


class RegistrationCodeResend(BaseModel):
    email: EmailStr


class UserLogin(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)


class AdminLogin(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=256)


class AdminPasswordResetRequest(BaseModel):
    email: EmailStr


class AdminPasswordResetConfirmation(BaseModel):
    email: EmailStr
    code: str = Field(pattern=r"^\d{6}$")
    new_password: str = Field(min_length=8, max_length=72)

    @field_validator("new_password")
    @classmethod
    def validate_admin_password_strength(cls, value: str):
        if not re.search(r"[a-z]", value):
            raise ValueError("Kata sandi harus memiliki minimal satu huruf kecil.")
        if not re.search(r"[A-Z]", value):
            raise ValueError("Kata sandi harus memiliki minimal satu huruf besar.")
        if not re.search(r"[0-9]", value):
            raise ValueError("Kata sandi harus memiliki minimal satu angka.")
        return value


class PlanConfig(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9-]{2,32}$")
    name: str = Field(min_length=2, max_length=60)
    price: int = Field(gt=0, le=100_000_000)
    duration_days: int = Field(gt=0, le=3650)
    max_invitations: int = Field(gt=0, le=1000)
    slug_mode: Literal["generated", "custom"]
    enabled: bool = True
    features: list[str] = Field(default_factory=list, max_length=12)
    bulk_upload_enabled: bool = False
    max_recipients: int = Field(default=1, ge=1, le=1000)
    reseller_enabled: bool = False
    max_resellers: int = Field(default=0, ge=0, le=1000)
    max_reseller_customers: int = Field(default=0, ge=0, le=10000)
    reseller_max_markup_percent: int = Field(default=0, ge=0, le=500)
    reseller_commission_percent: int = Field(default=0, ge=0, le=100)


class PaymentMethodConfig(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9-]{2,32}$")
    name: str = Field(min_length=2, max_length=60)
    provider: Literal["midtrans", "manual"]
    enabled: bool = True
    bank_name: str | None = Field(default=None, max_length=60)
    account_name: str | None = Field(default=None, max_length=80)
    account_number: str | None = Field(default=None, max_length=40)
    instructions: str | None = Field(default=None, max_length=500)

class AffiliateCombination(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9-]{2,40}$")
    name: str = Field(min_length=2, max_length=80)
    basic: int = Field(default=0, ge=0, le=1000)
    premium: int = Field(default=0, ge=0, le=1000)

    @model_validator(mode="after")
    def require_positive_quota(self):
        if self.basic + self.premium < 1:
            raise ValueError("Kombinasi affiliate harus memiliki minimal satu kuota.")
        return self

class BillingConfigUpdate(BaseModel):
    plans: list[PlanConfig] = Field(min_length=1, max_length=10)
    payment_methods: list[PaymentMethodConfig] = Field(min_length=1, max_length=12)
    dashboard_admin_limit: int = Field(default=3, ge=0, le=3)
    affiliate_combinations: list[AffiliateCombination] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def validate_affiliate_combinations(self):
        ids = [item.id for item in self.affiliate_combinations]
        if len(ids) != len(set(ids)):
            raise ValueError("ID kombinasi affiliate harus unik.")
        return self


class SeoConfigUpdate(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    description: str = Field(min_length=1, max_length=320)
    keywords: str = Field(default="", max_length=500)
    canonicalUrl: str = Field(default="", max_length=2048)
    ogImage: str = Field(default="", max_length=2048)
    noIndex: bool = False

    @field_validator("title", "description")
    @classmethod
    def require_nonempty_text(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Field SEO tidak boleh kosong.")
        return value

    @field_validator("keywords")
    @classmethod
    def normalize_keywords(cls, value):
        return ", ".join(keyword.strip() for keyword in value.split(",") if keyword.strip())

    @field_validator("canonicalUrl", "ogImage")
    @classmethod
    def validate_secure_url(cls, value):
        value = value.strip()
        if not value:
            return value
        parsed = urlparse(value)
        if parsed.scheme != "https" or not parsed.hostname:
            raise ValueError("URL SEO harus menggunakan HTTPS.")
        return value


class SiteContactConfigUpdate(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    phone: str = Field(default="", max_length=80)
    whatsapp_number: str = Field(default="", alias="whatsappNumber", max_length=80)
    whatsapp_message: str = Field(default="", alias="whatsappMessage", max_length=1000)


class PortalAdPageConfig(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    layout: Literal["grid", "list", "featured"] = "grid"


class PortalAdSlotConfig(BaseModel):
    enabled: bool = False
    label: str = Field(default="", max_length=120)
    title: str = Field(default="", max_length=180)
    description: str = Field(default="", max_length=500)
    image: str = Field(default="", max_length=4_000_000)
    href: str = Field(default="", max_length=2048)
    format: Literal["banner", "card", "link"] = "card"
    animation: Literal["none", "fade", "rise", "float"] = "fade"
    duration: int = Field(default=8, ge=1, le=120)
    imageWidth: int = Field(default=40, ge=20, le=100)
    imageHeight: int = Field(default=240, ge=120, le=600)

    @field_validator("href")
    @classmethod
    def validate_ad_href(cls, value):
        value = value.strip()
        if not value or value.startswith("#") or (value.startswith("/") and not value.startswith("//")):
            return value
        parsed = urlparse(value)
        if parsed.scheme not in {"http", "https"} or not parsed.hostname:
            raise ValueError("Tautan iklan harus berupa URL HTTP atau HTTPS yang valid.")
        return value

    @field_validator("image")
    @classmethod
    def validate_ad_image(cls, value):
        value = value.strip()
        if not value or value.startswith("data:image/"):
            return value
        parsed = urlparse(value)
        if parsed.scheme not in {"http", "https"} or not parsed.hostname:
            raise ValueError("Gambar iklan harus berupa URL HTTP atau HTTPS yang valid.")
        return value


class PortalAdsConfigUpdate(BaseModel):
    page: PortalAdPageConfig
    top: PortalAdSlotConfig
    midFeed: PortalAdSlotConfig
    sidebar: PortalAdSlotConfig
    floatingBottom: PortalAdSlotConfig


SEO_SITE_IDS = {"portal", "gibrig", "nunuy", "invitation"}


class DashboardAdminCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)


class AffiliateCreate(DashboardAdminCreate):
    basic_quota: int = Field(default=0, ge=0, le=1000)
    premium_quota: int = Field(default=0, ge=0, le=1000)

    @model_validator(mode="after")
    def require_affiliate_quota(self):
        if self.basic_quota + self.premium_quota < 1:
            raise ValueError("Affiliate harus mendapat minimal satu kuota Basic atau Premium.")
        return self

class AffiliateProgramUpdate(BaseModel):
    combination_id: str = Field(pattern=r"^[a-z0-9-]{2,40}$")


class DemoAccountCreate(DashboardAdminCreate):
    plan_id: str = Field(pattern=r"^[a-z0-9-]{2,32}$")
    combination_id: str | None = Field(default=None, pattern=r"^[a-z0-9-]{2,40}$")
    duration_days: int = Field(default=0, ge=0, le=3650)
    duration_hours: int = Field(default=24, ge=0, le=23)

    @model_validator(mode="after")
    def require_positive_duration(self):
        if self.duration_days == 0 and self.duration_hours == 0:
            raise ValueError("Masa demo harus lebih dari nol.")
        return self


class AffiliateUpdate(BaseModel):
    active: bool | None = None
    basic_quota: int | None = Field(default=None, ge=0, le=1000)
    premium_quota: int | None = Field(default=None, ge=0, le=1000)


class ResellerOrderCreate(BaseModel):
    customer_name: str = Field(min_length=2, max_length=80)
    customer_email: EmailStr
    customer_phone: str = Field(pattern=r"^[0-9+()\-\s]{8,24}$")
    plan_id: Literal["basic", "premium"]
    selling_price: int = Field(gt=0, le=100_000_000)

    @field_validator("customer_name", "customer_phone")
    @classmethod
    def normalize_reseller_customer_fields(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Data pelanggan tidak boleh kosong.")
        return value


class CommissionPayoutUpdate(BaseModel):
    payout_reference: str = Field(min_length=3, max_length=120)

    @field_validator("payout_reference")
    @classmethod
    def normalize_payout_reference(cls, value):
        return value.strip()


class AffiliateAdUpdate(BaseModel):
    ad_title: str | None = Field(default=None, max_length=100)
    ad_description: str | None = Field(default=None, max_length=300)
    ad_url: str | None = Field(default=None, max_length=500)
    ad_image: str | None = Field(default=None, max_length=1000)
    ad_active: bool | None = None

    @field_validator("ad_url", "ad_image")
    @classmethod
    def validate_ad_urls(cls, value):
        if value and (urlparse(value).scheme not in {"http", "https"} or not urlparse(value).netloc):
            raise ValueError("URL iklan harus memakai HTTP atau HTTPS.")
        return value


class AdminAffiliateUpdate(AffiliateAdUpdate):
    active: bool | None = None


class OwnerAdCreate(BaseModel):
    title: str = Field(min_length=3, max_length=100)
    description: str = Field(min_length=3, max_length=300)
    url: str = Field(min_length=8, max_length=500)
    image: str = Field(default="", max_length=1000)
    active: bool = True

    @field_validator("url", "image")
    @classmethod
    def validate_ad_urls(cls, value):
        if value and (urlparse(value).scheme not in {"http", "https"} or not urlparse(value).netloc):
            raise ValueError("URL iklan harus memakai HTTP atau HTTPS.")
        return value


class InvitationCreate(BaseModel):
    plan_id: str
    title: str = Field(min_length=2, max_length=120)
    content: dict
    slug: str | None = Field(default=None, max_length=64)


class InvitationUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=120)
    content: dict | None = None
    slug: str | None = Field(default=None, max_length=64)


class DraftTestShareRecipient(BaseModel):
    name: str = Field(min_length=2, max_length=120)

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str):
        name = value.strip()
        if len(name) < 2:
            raise ValueError("Nama tester minimal 2 karakter.")
        return name


class DraftTestShareCreate(BaseModel):
    recipients: list[DraftTestShareRecipient] = Field(min_length=1, max_length=DRAFT_TEST_SHARE_LIMIT)


class PaymentCreate(BaseModel):
    payment_method_id: str
    mobile: str | None = Field(default=None, min_length=8, max_length=24)
    plan_id: str | None = Field(default=None, pattern=r"^[a-z0-9-]{2,32}$")


class PaymentProof(BaseModel):
    transfer_reference: str = Field(min_length=3, max_length=100)


class GuestbookEntryCreate(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    message: str = Field(min_length=2, max_length=500)
    attendance: Literal["attending", "not_attending", "maybe"] = "attending"
    guests: int = Field(default=1, ge=1, le=10)


class GuestbookModeration(BaseModel):
    status: Literal["visible", "hidden"]


class PublicTestimonialCreate(BaseModel):
    kind: Literal["testimonial", "rating"] = "testimonial"
    site: Literal["portal", "gibrig", "nunuy", "invitation"]
    name: str = Field(min_length=2, max_length=80)
    event: str = Field(min_length=2, max_length=120)
    phone: str | None = Field(default=None, min_length=8, max_length=24, pattern=r"^[0-9+()\-\s]+$")
    email: EmailStr | None = None
    message: str | None = Field(default=None, max_length=1000)
    rating: int = Field(ge=1, le=5)
    image: str | None = Field(default=None, pattern=r"^/media/testimonials/[a-f0-9]{32}\.(?:jpg|png|webp|gif)$")
    video: str | None = Field(default=None, pattern=r"^/media/testimonials/[a-f0-9]{32}\.(?:mp4|webm|ogv)$")

    @model_validator(mode="before")
    @classmethod
    def provide_rating_metadata(cls, value):
        if isinstance(value, dict) and value.get("kind") == "rating":
            value = {
                **value,
                "name": value.get("name") or "Pengunjung",
                "event": "Rating website",
                "message": value.get("message"),
            }
        return value

    @field_validator("name", "event")
    @classmethod
    def normalize_testimonial_text(cls, value: str):
        value = value.strip()
        if not value:
            raise ValueError("Kolom testimoni tidak boleh kosong.")
        return value

    @field_validator("message")
    @classmethod
    def normalize_testimonial_message(cls, value: str | None):
        return value.strip() if value is not None else None

    @field_validator("phone")
    @classmethod
    def normalize_testimonial_phone(cls, value: str | None):
        return value.strip() if value is not None else None

    @field_validator("email", mode="before")
    @classmethod
    def normalize_testimonial_email(cls, value):
        return value.strip() or None if isinstance(value, str) else value

    @model_validator(mode="after")
    def validate_testimonial_message(self):
        if self.kind == "testimonial" and (self.message is None or len(self.message) < 10):
            raise ValueError("Testimoni harus berisi minimal 10 karakter.")
        if self.site == "nunuy" and self.kind == "testimonial" and not self.phone:
            raise ValueError("Nomor HP wajib diisi untuk testimoni Nunuy.")
        if self.kind == "rating" and self.message == "":
            self.message = None
        return self

class TestimonialModeration(BaseModel):
    status: Literal["visible", "hidden"]


class NunuyTestimonialItem(BaseModel):
    model_config = ConfigDict(extra="allow")

    active: bool = True
    name: str = Field(default="", max_length=80)
    text: str = Field(default="", max_length=1000)
    event: str = Field(default="", max_length=120)
    rating: int = Field(default=5, ge=1, le=5)
    image: str = Field(default="", max_length=2048)
    video: str = Field(default="", max_length=2048)


class NunuyTestimonialsContent(BaseModel):
    model_config = ConfigDict(extra="allow")

    label: str = Field(default="", max_length=80)
    title: str = Field(default="", max_length=160)
    emphasis: str = Field(default="", max_length=160)
    description: str = Field(default="", max_length=1000)
    items: list[NunuyTestimonialItem] = Field(default_factory=list, max_length=100)


class NunuyTestimonialsUpdate(BaseModel):
    testimonials: NunuyTestimonialsContent


class PublicNunuyConsultationCreate(BaseModel):
    couple: str = Field(min_length=2, max_length=120)
    phone: str = Field(min_length=8, max_length=24, pattern=r"^[0-9+()\-\s]+$")
    email: EmailStr | None = None
    wedding_date: date | None = None
    location: str | None = Field(default=None, max_length=160)
    guests: int | None = Field(default=None, ge=1, le=100000)
    service: str | None = Field(default=None, max_length=120)
    package: str | None = Field(default=None, max_length=120)
    budget: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("couple", "phone")
    @classmethod
    def normalize_required_contact(cls, value: str):
        value = value.strip()
        if not value:
            raise ValueError("Nama dan nomor WhatsApp wajib diisi.")
        return value

    @field_validator("location", "service", "package", "budget", "notes")
    @classmethod
    def normalize_optional_consultation_text(cls, value: str | None):
        return value.strip() or None if value is not None else None


class NunuyConsultationStatusUpdate(BaseModel):
    status: Literal["new", "contacted", "closed"]


class PublicContactTicketCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    subject: str = Field(min_length=4, max_length=160)
    message: str = Field(min_length=10, max_length=4000)

    @field_validator("name", "subject", "message")
    @classmethod
    def normalize_contact_ticket_text(cls, value: str):
        value = value.strip()
        if not value:
            raise ValueError("Kolom tidak boleh kosong.")
        return value


class InvitationTicketRecipient(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    phone: str = Field(pattern=r"^628[0-9]{7,11}$")
    category: str | None = Field(default=None, max_length=80)
    whatsapp_consent: bool = False

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str):
        name = value.strip()
        if len(name) < 2:
            raise ValueError("Nama penerima minimal 2 karakter.")
        return name

    @field_validator("category")
    @classmethod
    def normalize_category(cls, value: str | None):
        return value.strip() or None if value is not None else None


class InvitationTicketBatch(BaseModel):
    recipients: list[InvitationTicketRecipient] = Field(min_length=1, max_length=1000)
    bulk_upload: bool = False


class InvitationTicketDeliveryUpdate(BaseModel):
    status: Literal["pending", "sent", "failed"]


class InvitationTicketCheckIn(BaseModel):
    ticket_token: str = Field(min_length=32, max_length=64)


class AdminActivationUpdate(BaseModel):
    status: Literal["draft", "active", "published", "expired"]
    active_until: datetime | None = None


class AdminInvitationUpdate(InvitationUpdate):
    plan_id: str | None = None


bearer_scheme = HTTPBearer(auto_error=False)

DEFAULT_BILLING_CONFIG = {
    "plans": [
        {"id": "basic", "name": "Basic", "price": 99000, "duration_days": 30, "max_invitations": 1, "slug_mode": "generated", "enabled": True, "features": ["1 undangan aktif", "Template dasar", "Link undangan otomatis"], "bulk_upload_enabled": False, "max_recipients": 1, "reseller_enabled": False, "max_resellers": 0, "max_reseller_customers": 0, "reseller_max_markup_percent": 0, "reseller_commission_percent": 0},
        {"id": "premium", "name": "Premium", "price": 249000, "duration_days": 365, "max_invitations": 5, "slug_mode": "custom", "enabled": False, "features": ["5 undangan aktif", "Link otomatis dan dapat diedit", "RSVP dan buku tamu"], "bulk_upload_enabled": True, "max_recipients": 1000, "reseller_enabled": False, "max_resellers": 0, "max_reseller_customers": 0, "reseller_max_markup_percent": 0, "reseller_commission_percent": 0},
        {"id": "business", "name": "Business", "price": 599000, "duration_days": 365, "max_invitations": 100, "slug_mode": "custom", "enabled": False, "features": ["100 undangan aktif", "Link otomatis dan dapat diedit", "Statistik lengkap"], "bulk_upload_enabled": True, "max_recipients": 1000, "reseller_enabled": True, "max_resellers": 100, "max_reseller_customers": 1000, "reseller_max_markup_percent": 100, "reseller_commission_percent": 10},
    ],
    "payment_methods": [
        {"id": "midtrans", "name": "Midtrans checkout", "provider": "midtrans", "enabled": True},
        {"id": "bank-transfer", "name": "Transfer bank", "provider": "manual", "enabled": False, "bank_name": "", "account_name": "", "account_number": "", "instructions": "Pembayaran diverifikasi oleh admin."},
    ],
    "dashboard_admin_limit": 3,
    "affiliate_combinations": [
        {"id": "basic-5-premium-1", "name": "5 Basic + 1 Premium", "basic": 5, "premium": 1},
        {"id": "basic-1-premium-2", "name": "1 Basic + 2 Premium", "basic": 1, "premium": 2},
        {"id": "premium-3", "name": "3 Premium", "basic": 0, "premium": 3},
        {"id": "basic-8", "name": "8 Basic", "basic": 8, "premium": 0},
    ],
    "schema_version": 6,
}

def get_jwt_secret():
    secret = os.environ.get("JWT_SECRET", "")
    if len(secret) < 32:
        raise HTTPException(status_code=503, detail="JWT_SECRET belum dikonfigurasi.")
    return secret


def get_gmail_smtp_settings():
    app_password = os.environ.get("GMAIL_SMTP_APP_PASSWORD", "").strip().replace(" ", "")
    if not app_password:
        raise HTTPException(
            status_code=503,
            detail="GMAIL_SMTP_APP_PASSWORD harus dikonfigurasi untuk mengirim OTP.",
        )
    return {"app_password": app_password}


def ensure_utc(value):
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


async def reserve_contact_ticket_submission(email):
    now = datetime.now(timezone.utc)
    email_key = hashlib.sha256(email.strip().lower().encode("utf-8")).hexdigest()
    async with _contact_ticket_submissions_lock:
        for key, timestamps in list(_contact_ticket_submissions.items()):
            active_timestamps = [
                timestamp for timestamp in timestamps
                if now - timestamp < CONTACT_TICKET_RATE_WINDOW
            ]
            if active_timestamps:
                _contact_ticket_submissions[key] = active_timestamps
            else:
                _contact_ticket_submissions.pop(key, None)

        recent_submissions = _contact_ticket_submissions.get(email_key, [])
        if len(recent_submissions) >= CONTACT_TICKET_RATE_LIMIT:
            raise HTTPException(
                status_code=429,
                detail="Batas pengiriman tiket tercapai. Coba lagi dalam satu jam.",
            )
        _contact_ticket_submissions[email_key] = [*recent_submissions, now]


async def send_registration_code_email(email, full_name, code):
    settings = get_gmail_smtp_settings()
    text_body = (
        f"Halo {full_name},\n\n"
        f"Kode OTP pendaftaran Nuansa Invite Anda adalah: {code}\n\n"
        "Kode berlaku selama 10 menit dan hanya dapat digunakan satu kali. "
        "Jangan bagikan kode ini kepada siapa pun.\n\n"
        "Jika Anda tidak merasa mendaftar, abaikan email ini."
    )
    safe_name = escape(full_name)
    html_body = (
        f"<p>Halo {safe_name},</p>"
        f"<p>Kode OTP pendaftaran Nuansa Invite Anda adalah: <strong>{escape(code)}</strong></p>"
        "<p>Kode berlaku selama 10 menit dan hanya dapat digunakan satu kali. "
        "Jangan bagikan kode ini kepada siapa pun.</p>"
        "<p>Jika Anda tidak merasa mendaftar, abaikan email ini.</p>"
    )
    message = EmailMessage(policy=SMTP_POLICY)
    message["Subject"] = "Kode OTP pendaftaran Nuansa Invite"
    message["From"] = formataddr((GMAIL_SMTP_FROM_NAME, GMAIL_SMTP_USERNAME))
    message["To"] = email
    message.set_content(text_body)
    message.add_alternative(html_body, subtype="html")
    try:
        await asyncio.to_thread(
            _send_gmail_smtp_message,
            message,
            settings["app_password"],
        )
    except smtplib.SMTPAuthenticationError as error:
        logging.getLogger(__name__).warning(
            "Gmail SMTP menolak autentikasi untuk OTP (SMTP %s).",
            error.smtp_code,
        )
        raise HTTPException(
            status_code=502,
            detail="Email OTP gagal dikirim karena autentikasi Gmail SMTP ditolak. Periksa Google App Password.",
        ) from None
    except (smtplib.SMTPException, OSError) as error:
        logging.getLogger(__name__).warning(
            "Pengiriman OTP Gmail SMTP gagal (%s).",
            type(error).__name__,
        )
        raise HTTPException(
            status_code=502,
            detail="Email OTP gagal dikirim melalui Gmail SMTP. Coba lagi beberapa saat.",
        ) from None


async def send_admin_password_reset_email(email, code, settings):
    text_body = (
        "Kami menerima permintaan untuk mengatur ulang kata sandi admin.\n\n"
        f"Kode verifikasi Anda: {code}\n\n"
        "Kode berlaku selama 10 menit dan hanya dapat digunakan satu kali. "
        "Jika Anda tidak meminta pengaturan ulang kata sandi, abaikan email ini."
    )
    html_body = (
        "<p>Kami menerima permintaan untuk mengatur ulang kata sandi admin.</p>"
        f"<p>Kode verifikasi Anda: <strong>{escape(code)}</strong></p>"
        "<p>Kode berlaku selama 10 menit dan hanya dapat digunakan satu kali. "
        "Jika Anda tidak meminta pengaturan ulang kata sandi, abaikan email ini.</p>"
    )
    message = EmailMessage(policy=SMTP_POLICY)
    message["Subject"] = "Kode pengaturan ulang kata sandi admin"
    message["From"] = formataddr((GMAIL_SMTP_FROM_NAME, GMAIL_SMTP_USERNAME))
    message["To"] = email
    message.set_content(text_body)
    message.add_alternative(html_body, subtype="html")
    try:
        await asyncio.to_thread(_send_gmail_smtp_message, message, settings["app_password"])
    except smtplib.SMTPAuthenticationError as error:
        logging.getLogger(__name__).warning(
            "Gmail SMTP menolak autentikasi untuk reset kata sandi admin (SMTP %s).",
            error.smtp_code,
        )
        raise HTTPException(
            status_code=502,
            detail="Kode reset gagal dikirim karena autentikasi Gmail SMTP ditolak. Periksa Google App Password.",
        ) from None
    except (smtplib.SMTPException, OSError) as error:
        logging.getLogger(__name__).warning(
            "Pengiriman kode reset kata sandi admin gagal (%s).",
            type(error).__name__,
        )
        raise HTTPException(
            status_code=502,
            detail="Kode reset gagal dikirim melalui Gmail SMTP. Coba lagi beberapa saat.",
        ) from None


async def send_contact_ticket_emails(payload, ticket_id, settings):
    email = str(payload.email)
    subject = f"[{ticket_id}] {payload.subject}"
    safe_name = escape(payload.name)
    safe_email = escape(email)
    safe_subject = escape(payload.subject)
    safe_message = escape(payload.message).replace("\n", "<br>")

    notification = EmailMessage(policy=SMTP_POLICY)
    notification["Subject"] = subject
    notification["From"] = formataddr((GMAIL_SMTP_FROM_NAME, GMAIL_SMTP_USERNAME))
    notification["To"] = GMAIL_SMTP_USERNAME
    notification["Reply-To"] = formataddr((payload.name, email))
    notification.set_content(
        f"Tiket {ticket_id}\n"
        f"Nama: {payload.name}\n"
        f"Email: {email}\n"
        f"Subjek: {payload.subject}\n\n"
        f"{payload.message}"
    )
    notification.add_alternative(
        f"<h2>Tiket {escape(ticket_id)}</h2>"
        f"<p><strong>Nama:</strong> {safe_name}<br>"
        f"<strong>Email:</strong> {safe_email}<br>"
        f"<strong>Subjek:</strong> {safe_subject}</p>"
        f"<p>{safe_message}</p>",
        subtype="html",
    )

    confirmation = EmailMessage(policy=SMTP_POLICY)
    confirmation["Subject"] = f"Kami menerima pesan Anda [{ticket_id}]"
    confirmation["From"] = formataddr((GMAIL_SMTP_FROM_NAME, GMAIL_SMTP_USERNAME))
    confirmation["To"] = email
    confirmation["Reply-To"] = GMAIL_SMTP_USERNAME
    confirmation.set_content(
        f"Halo {payload.name},\n\n"
        f"Kami menerima pesan Anda dengan nomor tiket {ticket_id}.\n"
        f"Subjek: {payload.subject}\n\n"
        "Tim Nuansa Invite akan membalas melalui email ini.\n\n"
        "Salam,\nNuansa Invite"
    )
    confirmation.add_alternative(
        f"<p>Halo {safe_name},</p>"
        f"<p>Kami menerima pesan Anda dengan nomor tiket "
        f"<strong>{escape(ticket_id)}</strong>.</p>"
        f"<p>Subjek: {safe_subject}</p>"
        "<p>Tim Nuansa Invite akan membalas melalui email ini.</p>"
        "<p>Salam,<br>Nuansa Invite</p>",
        subtype="html",
    )

    try:
        await asyncio.to_thread(_send_gmail_smtp_message, notification, settings["app_password"])
        await asyncio.to_thread(_send_gmail_smtp_message, confirmation, settings["app_password"])
    except smtplib.SMTPAuthenticationError as error:
        logging.getLogger(__name__).warning(
            "Gmail SMTP menolak autentikasi untuk tiket kontak (SMTP %s).",
            error.smtp_code,
        )
        raise HTTPException(
            status_code=502,
            detail="Tiket gagal dikirim karena autentikasi Gmail SMTP ditolak. Periksa Google App Password.",
        ) from None
    except (smtplib.SMTPException, OSError) as error:
        logging.getLogger(__name__).warning(
            "Pengiriman tiket kontak Gmail SMTP gagal (%s).",
            type(error).__name__,
        )
        raise HTTPException(
            status_code=502,
            detail="Tiket gagal dikirim melalui Gmail SMTP. Coba lagi beberapa saat.",
        ) from None


def _send_gmail_smtp_message(message, app_password):
    with smtplib.SMTP(GMAIL_SMTP_HOST, GMAIL_SMTP_PORT, timeout=15) as client:
        client.ehlo()
        client.starttls(context=ssl.create_default_context())
        client.ehlo()
        client.login(GMAIL_SMTP_USERNAME, app_password)
        client.send_message(message)


def create_access_token(user_id: str, role: str = "user", scope: str | None = None):
    expires_at = datetime.now(timezone.utc) + timedelta(hours=12)
    payload = {"sub": user_id, "role": role, "exp": expires_at}
    if role == "admin":
        payload["scope"] = scope or "all"
    return jwt.encode(payload, get_jwt_secret(), algorithm="HS256")


async def get_billing_config():
    saved = await db.platform_settings.find_one({"key": "billing"}, {"_id": 0, "key": 0})
    if saved:
        previous_schema_version = saved.get("schema_version", 0)
        for plan in saved.get("plans", []):
            default_plan = next((item for item in DEFAULT_BILLING_CONFIG["plans"] if item["id"] == plan["id"]), None)
            plan.setdefault("max_invitations", default_plan["max_invitations"] if default_plan else 1)
            if default_plan:
                for field in (
                    "bulk_upload_enabled",
                    "max_recipients",
                    "reseller_enabled",
                    "max_resellers",
                    "max_reseller_customers",
                    "reseller_max_markup_percent",
                    "reseller_commission_percent",
                ):
                    plan.setdefault(field, default_plan[field])
            if plan["id"] == "premium" and previous_schema_version < 2:
                if plan["max_invitations"] == 3:
                    plan["max_invitations"] = 5
                plan["features"] = [
                    "5 undangan aktif" if feature == "3 undangan aktif" else feature
                    for feature in plan.get("features", [])
                ]
            if plan["id"] in {"premium", "business"}:
                plan["features"] = [
                    "Link otomatis dan dapat diedit" if feature == "Custom link" else feature
                    for feature in plan.get("features", [])
                ]
        for method in saved.get("payment_methods", []):
                if method.get("provider") == "mayar":
                    method["provider"] = "midtrans"
                    method["name"] = "Midtrans checkout"
                elif method.get("provider") == "midtrans":
                    method["name"] = "Midtrans checkout"
                if method.get("provider") == "manual" or method.get("id") == "bank-transfer":
                    method["provider"] = "manual"
                method.pop("payment_code", None)
                method.pop("gateway", None)
        saved.setdefault("dashboard_admin_limit", DEFAULT_BILLING_CONFIG["dashboard_admin_limit"])
        saved.setdefault("affiliate_combinations", DEFAULT_BILLING_CONFIG["affiliate_combinations"])
        if previous_schema_version < 6:
            for plan in saved.get("plans", []):
                plan["enabled"] = plan.get("id") == "basic"
            await db.platform_settings.update_one(
                {"key": "billing"},
                {"$set": {"plans": saved.get("plans", []), "schema_version": 6}},
            )
        saved["schema_version"] = 6
        return saved
    await db.platform_settings.update_one(
        {"key": "billing"},
        {"$setOnInsert": {**DEFAULT_BILLING_CONFIG, "key": "billing"}},
        upsert=True,
    )
    return DEFAULT_BILLING_CONFIG


def package_entitlements(plan: dict):
    return {
        "bulk_upload_enabled": bool(plan.get("bulk_upload_enabled", False)),
        "max_recipients": int(plan.get("max_recipients", 1)),
        "reseller_enabled": bool(plan.get("reseller_enabled", False)),
        "max_resellers": int(plan.get("max_resellers", 0)),
        "max_reseller_customers": int(plan.get("max_reseller_customers", 0)),
        "reseller_max_markup_percent": int(plan.get("reseller_max_markup_percent", 0)),
        "reseller_commission_percent": int(plan.get("reseller_commission_percent", 0)),
        "max_invitations": int(plan.get("max_invitations", 1)),
    }


def invitation_entitlements(invitation: dict):
    saved = invitation.get("package_entitlements")
    if isinstance(saved, dict):
        return saved
    legacy_plan = next(
        (plan for plan in DEFAULT_BILLING_CONFIG["plans"] if plan["id"] == invitation.get("plan_id")),
        None,
    )
    return package_entitlements(legacy_plan or {})


async def acquire_package_capacity_lock(owner_id: str, plan_id: str):
    lock_id = f"{owner_id}:{plan_id}"
    token = secrets.token_urlsafe(24)
    now = datetime.now(timezone.utc)
    try:
        lock = await db.package_capacity_locks.find_one_and_update(
            {
                "_id": lock_id,
                "$or": [
                    {"expires_at": {"$lte": now.isoformat()}},
                    {"expires_at": {"$exists": False}},
                ],
            },
            {"$set": {
                "token": token,
                "expires_at": (now + timedelta(minutes=2)).isoformat(),
            }},
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="Pembuatan pembayaran untuk paket ini sedang berlangsung. Coba kembali sebentar lagi.") from None
    if lock is None or lock.get("token") != token:
        raise HTTPException(status_code=409, detail="Pembuatan pembayaran untuk paket ini sedang berlangsung. Coba kembali sebentar lagi.")
    return lock_id, token


async def release_package_capacity_lock(lock_id: str, token: str):
    await db.package_capacity_locks.update_one(
        {"_id": lock_id, "token": token},
        {"$unset": {"token": "", "expires_at": ""}},
    )


async def write_audit_log(actor: dict, action: str, target_type: str, target_id: str, details: dict | None = None):
    await db.audit_logs.insert_one({
        "id": str(uuid.uuid4()),
        "actor_id": actor.get("id") or actor.get("email"),
        "actor_role": actor.get("role", "admin"),
        "action": action,
        "target_type": target_type,
        "target_id": target_id,
        "details": details or {},
        "created_at": datetime.now(timezone.utc).isoformat(),
    })


def decode_admin_credentials(credentials: HTTPAuthorizationCredentials):
    if credentials is None:
        raise HTTPException(status_code=401, detail="Admin harus login.")
    try:
        payload = jwt.decode(credentials.credentials, get_jwt_secret(), algorithms=["HS256"])
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Sesi admin tidak valid.") from None
    if payload.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Akses admin diperlukan.")
    return {"email": payload["sub"], "scope": payload.get("scope", "all")}


async def require_admin(credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme)):
    admin = decode_admin_credentials(credentials)
    if admin["scope"] != "all":
        raise HTTPException(status_code=403, detail="Akses Super Admin diperlukan.")
    return admin


async def require_authenticated_admin(credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme)):
    return decode_admin_credentials(credentials)


async def require_super_admin(credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme)):
    return await require_admin(credentials)


async def require_site_admin(
    site: str,
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
):
    admin = decode_admin_credentials(credentials)
    if admin["scope"] not in {"all", site}:
        raise HTTPException(status_code=403, detail="Akun admin tidak memiliki akses ke website ini.")
    return admin


async def require_nunuy_admin(credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme)):
    admin = decode_admin_credentials(credentials)
    if admin["scope"] not in {"all", "nunuy"}:
        raise HTTPException(status_code=403, detail="Akun admin tidak memiliki akses ke website ini.")
    return admin


def verify_admin_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except (TypeError, ValueError):
        return False


def get_site_admin_accounts():
    raw_accounts = os.environ.get("SITE_ADMIN_CREDENTIALS_JSON", "").strip()
    if not raw_accounts:
        return {}
    try:
        accounts = json.loads(raw_accounts)
    except ValueError:
        raise HTTPException(status_code=503, detail="SITE_ADMIN_CREDENTIALS_JSON tidak valid.") from None
    allowed_sites = {"nunuy", "gibrig", "invitation"}
    if not isinstance(accounts, dict) or set(accounts) - allowed_sites:
        raise HTTPException(status_code=503, detail="Konfigurasi akun admin situs tidak valid.")
    for site, account in accounts.items():
        if not isinstance(account, dict) or not account.get("email") or not account.get("password_hash"):
            raise HTTPException(status_code=503, detail=f"Kredensial admin {site} belum lengkap.")
    return accounts


def get_configured_admin_account(email):
    admin_email = os.environ.get("ADMIN_EMAIL", "").strip().lower()
    password_hash = os.environ.get("ADMIN_PASSWORD_HASH", "").strip()
    if admin_email and password_hash and email == admin_email:
        return {"scope": "all", "password_hash": password_hash}

    for site, account in get_site_admin_accounts().items():
        if email == account["email"].strip().lower():
            return {"scope": site, "password_hash": account["password_hash"]}
    return None


def slugify(value: str):
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return slug[:64].strip("-")


async def get_owned_invitation(invitation_id: str, owner_id: str):
    invitation = await db.invitations.find_one(
        {"id": invitation_id, "owner_id": owner_id},
        {"_id": 0},
    )
    if invitation is None:
        raise HTTPException(status_code=404, detail="Undangan tidak ditemukan.")
    return invitation


async def require_dashboard_owner(user: dict):
    if user.get("role") in {"dashboard_admin", "affiliate"}:
        raise HTTPException(status_code=403, detail="Fitur ini hanya tersedia untuk pemilik akun.")
    return user


async def get_dashboard_invitation(invitation_id: str, user: dict):
    if user.get("role") == "dashboard_admin":
        if not user.get("active", True):
            raise HTTPException(status_code=403, detail="Akses admin dashboard sudah dinonaktifkan.")
        invitation = await db.invitations.find_one(
            {"id": invitation_id, "owner_id": user.get("owner_id")},
            {"_id": 0},
        )
        if invitation is None or invitation.get("status") not in {"active", "published"}:
            raise HTTPException(status_code=404, detail="Undangan tidak ditemukan.")
        return invitation
    if user.get("role") == "affiliate":
        if not user.get("active", True):
            raise HTTPException(status_code=403, detail="Akses affiliate sudah dinonaktifkan.")
        invitation = await db.invitations.find_one(
            {"id": invitation_id, "affiliate_id": user["id"]},
            {"_id": 0},
        )
        if invitation is None or invitation.get("status") not in {"active", "published"}:
            raise HTTPException(status_code=404, detail="Undangan tidak ditemukan.")
        return invitation
    return await get_owned_invitation(invitation_id, user["id"])


async def active_reseller_entitlements(user: dict):
    await require_dashboard_owner(user)
    now = datetime.now(timezone.utc).isoformat()
    if user.get("is_demo") and user.get("demo_until", "") > now:
        config = await get_billing_config()
        demo_plan = next((plan for plan in config["plans"] if plan["id"] == user.get("demo_plan_id")), None)
        if demo_plan and demo_plan.get("reseller_enabled"):
            return [package_entitlements(demo_plan)]
    invitations = await db.invitations.find({
        "owner_id": user["id"],
        "status": {"$in": ["active", "published"]},
        "active_until": {"$gt": now},
    }, {"_id": 0, "plan_id": 1, "package_entitlements": 1}).to_list(length=500)
    default_entitlements = {
        plan["id"]: plan for plan in DEFAULT_BILLING_CONFIG["plans"]
    }
    return [
        invitation.get("package_entitlements", package_entitlements(
            default_entitlements.get(invitation.get("plan_id"), {})
        ))
        for invitation in invitations
        if invitation.get("package_entitlements", {}).get(
            "reseller_enabled",
            default_entitlements.get(invitation.get("plan_id"), {}).get("reseller_enabled", False),
        )
    ]


async def require_business_owner(user: dict):
    return bool(await active_reseller_entitlements(user))


async def has_active_invitation_package(owner_id: str):
    invitations = await db.invitations.find({
        "owner_id": owner_id,
        "status": {"$in": ["active", "published"]},
    }, {"_id": 0, "active_until": 1}).to_list(length=500)
    now = datetime.now(timezone.utc)
    for invitation in invitations:
        try:
            value = invitation["active_until"]
            active_until = value if isinstance(value, datetime) else datetime.fromisoformat(value.replace("Z", "+00:00"))
        except (AttributeError, KeyError, TypeError, ValueError):
            continue
        if active_until.tzinfo is None:
            active_until = active_until.replace(tzinfo=timezone.utc)
        if active_until > now:
            return True
    return False


async def activate_invitation(payment):
    now = datetime.now(timezone.utc)
    invitation = await db.invitations.find_one(
        {"id": payment["invitation_id"]},
        {"_id": 0, "active_until": 1, "plan_id": 1},
    )
    plan_id = payment.get("plan_id") or (invitation or {}).get("plan_id")
    current_expiry = invitation.get("active_until") if invitation else None
    if current_expiry:
        parsed_expiry = datetime.fromisoformat(current_expiry)
        if parsed_expiry > now:
            now = parsed_expiry
    expires_at = now + timedelta(days=payment["duration_days"])
    await db.invitations.update_one(
        {"id": payment["invitation_id"]},
        {"$set": {
            "status": "published",
            "payment_id": payment["id"],
            **({"plan_id": plan_id} if plan_id else {}),
            "activated_at": now.isoformat(),
            "published_at": now.isoformat(),
            "active_until": expires_at.isoformat(),
            "pending_payment_id": None,
            "draft_test_share_batch_id": None,
            "package_entitlements": payment.get("package_entitlements", package_entitlements(
                next((plan for plan in DEFAULT_BILLING_CONFIG["plans"] if plan["id"] == plan_id), {})
            )),
            "updated_at": now.isoformat(),
        }},
    )


async def set_payment_status(payment, status: str, provider_status: str | None = None):
    was_paid = payment.get("status") == "paid"
    if was_paid and status != "paid":
        return
    result = await db.payment_orders.update_one(
        {"id": payment["id"], "status": payment.get("status")},
        {"$set": {
            "status": status,
            "provider_status": provider_status,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }},
    )
    if result.matched_count == 0:
        return
    if status == "paid" and not was_paid:
        await activate_invitation(payment)
        if payment.get("order_type") == "reseller":
            now = datetime.now(timezone.utc).isoformat()
            order = await db.reseller_orders.find_one({"payment_id": payment["id"]}, {"_id": 0})
            if order:
                await db.reseller_orders.update_one(
                    {"payment_id": payment["id"]},
                    {"$set": {"status": "paid", "paid_at": now, "updated_at": now}},
                )
                await db.reseller_commissions.create_index("payment_id", unique=True)
                commission = {
                    "id": str(uuid.uuid4()),
                    "payment_id": payment["id"],
                    "order_id": order["order_id"],
                    "owner_id": order["owner_id"],
                    "reseller_id": order["reseller_id"],
                    "customer_id": order["customer_id"],
                    "base_amount": order["base_price"],
                    "selling_amount": order["selling_price"],
                    "commission_percent": order["commission_percent"],
                    "amount": order["commission_amount"],
                    "status": "payable",
                    "created_at": now,
                }
                try:
                    await db.reseller_commissions.insert_one(commission)
                except DuplicateKeyError:
                    pass


def public_reseller_commission(commission: dict):
    return {
        "id": commission["id"],
        "order_id": commission["order_id"],
        "reseller_id": commission["reseller_id"],
        "reseller_name": commission.get("reseller_name", ""),
        "customer_name": commission.get("customer_name", ""),
        "amount": commission["amount"],
        "commission_percent": commission["commission_percent"],
        "status": commission["status"],
        "created_at": commission["created_at"],
        "paid_at": commission.get("paid_at"),
    }


def public_payment(payment):
    return {
        "id": payment["id"],
        "order_id": payment["order_id"],
        "status": payment["status"],
        "amount": payment["amount"],
        "payment_method": payment["payment_method"],
        "redirect_url": payment.get("redirect_url"),
        "manual_details": payment.get("manual_details"),
        "expires_at": payment["expires_at"],
        "transfer_reference": payment.get("transfer_reference"),
    }


def midtrans_api_base_url():
    return "https://api.sandbox.midtrans.com" if os.environ.get("MIDTRANS_IS_SANDBOX", "false").lower() == "true" else "https://api.midtrans.com"


def midtrans_snap_base_url():
    return "https://app.sandbox.midtrans.com" if os.environ.get("MIDTRANS_IS_SANDBOX", "false").lower() == "true" else "https://app.midtrans.com"


async def midtrans_request(method, path, **kwargs):
    server_key = os.environ.get("MIDTRANS_SERVER_KEY", "").strip()
    if not server_key:
        raise HTTPException(status_code=503, detail="MIDTRANS_SERVER_KEY belum dikonfigurasi.")
    base_url = midtrans_snap_base_url() if path.startswith("/snap/") else midtrans_api_base_url()
    try:
        async with httpx.AsyncClient(timeout=20) as client_http:
            response = await client_http.request(
                method,
                f"{base_url}{path}",
                auth=(server_key, ""),
                headers={"Accept": "application/json", "Content-Type": "application/json"},
                **kwargs,
            )
        response.raise_for_status()
    except httpx.HTTPStatusError as error:
        logger.warning("Midtrans API rejected request with status %s", error.response.status_code)
        raise HTTPException(status_code=502, detail="Midtrans menolak permintaan pembayaran. Periksa konfigurasi Server Key.") from None
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="API Midtrans tidak dapat dihubungi.") from None
    try:
        result = response.json()
    except ValueError:
        raise HTTPException(status_code=502, detail="Midtrans mengirim respons yang tidak valid.") from None
    if not isinstance(result, dict):
        raise HTTPException(status_code=502, detail="Midtrans mengirim format respons yang tidak dikenal.")
    return result


async def create_midtrans_transaction(payment, user, mobile=None):
    full_name = " ".join(str(user.get("full_name") or "").split()) or "Pengguna Nuansa Invite"
    name_parts = full_name.split(" ", 1)
    customer_details = {
        "first_name": name_parts[0][:50],
        "email": user["email"],
    }
    if len(name_parts) > 1:
        customer_details["last_name"] = name_parts[1][:50]
    if mobile:
        customer_details["phone"] = mobile
    transaction = await midtrans_request(
        "POST",
        "/snap/v1/transactions",
        json={
            "transaction_details": {
                "order_id": payment["order_id"],
                "gross_amount": payment["amount"],
            },
            "item_details": [{
                "id": payment["plan_id"][:50],
                "price": payment["amount"],
                "quantity": 1,
                "name": f"Paket {payment['plan_name']} - Nuansa Invite"[:50],
            }],
            "customer_details": customer_details,
        },
    )
    token = transaction.get("token")
    redirect_url = transaction.get("redirect_url")
    parsed_url = urlparse(redirect_url) if isinstance(redirect_url, str) else None
    allowed_hosts = {"app.midtrans.com", "app.sandbox.midtrans.com"}
    if (
        not isinstance(token, str)
        or not token
        or parsed_url is None
        or parsed_url.scheme != "https"
        or parsed_url.hostname not in allowed_hosts
    ):
        raise HTTPException(status_code=502, detail="Midtrans tidak mengembalikan token dan tautan checkout yang valid.")
    payment["midtrans_token"] = token
    if isinstance(transaction.get("transaction_id"), str):
        payment["midtrans_transaction_id"] = transaction["transaction_id"]
    return redirect_url


def public_user(user):
    result = {
        "id": user["id"],
        "full_name": user["full_name"],
        "email": user["email"],
        "role": user.get("role", "user"),
        "active": user.get("active", True),
        "owner_id": user.get("owner_id"),
    }
    if user.get("is_test_account") is True:
        result["is_test_account"] = True
        result["test_access_until"] = user.get("test_access_until")
    if user.get("is_demo"):
        result["is_demo"] = True
        result["demo_until"] = user.get("demo_until")
        result["demo_plan_id"] = user.get("demo_plan_id")
    if user.get("role") == "affiliate":
        result["basic_quota"] = user.get("basic_quota", 0)
        result["premium_quota"] = user.get("premium_quota", 0)
    return result


def test_account_access_expired(user: dict):
    if user.get("is_test_account") is not True:
        return False
    expires_at = user.get("test_access_until")
    if not expires_at:
        return True
    try:
        parsed_expiry = datetime.fromisoformat(expires_at)
    except ValueError:
        return True
    if parsed_expiry.tzinfo is None:
        parsed_expiry = parsed_expiry.replace(tzinfo=timezone.utc)
    return parsed_expiry <= datetime.now(timezone.utc)


async def demo_account_expired(user: dict):
    account = user
    if user.get("role") in {"dashboard_admin", "affiliate"} and user.get("owner_id"):
        owner = await db.users.find_one({"id": user["owner_id"]}, {"_id": 0, "is_demo": 1, "demo_until": 1})
        if owner and owner.get("is_demo"):
            account = owner
    if not account.get("is_demo") or not account.get("demo_until"):
        return False
    expires_at = datetime.fromisoformat(account["demo_until"])
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    return expires_at <= datetime.now(timezone.utc)


async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme)):
    if credentials is None:
        raise HTTPException(status_code=401, detail="Silakan masuk untuk melanjutkan.")

    try:
        payload = jwt.decode(credentials.credentials, get_jwt_secret(), algorithms=["HS256"])
        user_id = payload["sub"]
    except (jwt.InvalidTokenError, KeyError):
        raise HTTPException(status_code=401, detail="Sesi tidak valid atau sudah kedaluwarsa.") from None

    user = await db.users.find_one({"id": user_id}, {"_id": 0, "password_hash": 0})
    if user is None:
        raise HTTPException(status_code=401, detail="Akun tidak ditemukan.")
    if user.get("role") in {"dashboard_admin", "affiliate"} and not user.get("active", True):
        raise HTTPException(status_code=403, detail="Akses akun sudah dinonaktifkan pemilik.")
    if test_account_access_expired(user):
        raise HTTPException(status_code=403, detail="Masa akses akun tester sudah berakhir.")
    if await demo_account_expired(user):
        raise HTTPException(status_code=403, detail="Masa akun demo sudah berakhir.")
    return user


@api_router.get("/")
async def root():
    return {"message": "Nuansa Invite API is running"}


@api_router.get("/public/seo/{site}")
async def get_public_seo_config(site: str):
    if site not in SEO_SITE_IDS:
        raise HTTPException(status_code=404, detail="Website SEO tidak ditemukan.")
    saved = await db.platform_settings.find_one({"key": f"seo:{site}"}, {"_id": 0, "key": 0})
    if saved is None:
        return {"site": site, "seo": None}
    return {"site": site, "seo": {key: value for key, value in saved.items() if key != "key"}}


@api_router.get("/admin/seo/{site}")
async def get_admin_seo_config(site: str, _admin=Depends(require_site_admin)):
    if site not in SEO_SITE_IDS:
        raise HTTPException(status_code=404, detail="Website SEO tidak ditemukan.")
    saved = await db.platform_settings.find_one({"key": f"seo:{site}"}, {"_id": 0, "key": 0})
    seo = None if saved is None else {key: value for key, value in saved.items() if key != "key"}
    return {"site": site, "seo": seo}


@api_router.put("/admin/seo/{site}")
async def update_admin_seo_config(site: str, payload: SeoConfigUpdate, _admin=Depends(require_site_admin)):
    if site not in SEO_SITE_IDS:
        raise HTTPException(status_code=404, detail="Website SEO tidak ditemukan.")
    config = payload.model_dump()
    await db.platform_settings.update_one(
        {"key": f"seo:{site}"},
        {"$set": {"key": f"seo:{site}", **config}},
        upsert=True,
    )
    await write_audit_log(_admin, "seo.config.updated", "seo_config", site, {
        "title": config["title"],
        "no_index": config["noIndex"],
    })
    return {"site": site, "seo": config}


@api_router.get("/public/site-contact/{site}")
async def get_public_site_contact(site: str):
    if site not in SEO_SITE_IDS:
        raise HTTPException(status_code=404, detail="Website tidak ditemukan.")
    saved = await db.platform_settings.find_one({"key": f"site-contact:{site}"}, {"_id": 0, "key": 0})
    if saved is None:
        return {"site": site, "contact": None}
    contact = {key: value for key, value in saved.items() if key != "key"}
    contact = SiteContactConfigUpdate(**contact).model_dump(by_alias=True)
    return {"site": site, "contact": contact}


@api_router.put("/admin/site-contact/{site}")
async def update_site_contact(
    site: str,
    payload: SiteContactConfigUpdate,
    _admin=Depends(require_site_admin),
):
    if site not in SEO_SITE_IDS:
        raise HTTPException(status_code=404, detail="Website tidak ditemukan.")
    config = payload.model_dump(by_alias=True)
    await db.platform_settings.update_one(
        {"key": f"site-contact:{site}"},
        {"$set": {"key": f"site-contact:{site}", **config}},
        upsert=True,
    )
    return {"site": site, "contact": config}


@api_router.get("/public/portal-ads")
async def get_public_portal_ads():
    saved = await db.platform_settings.find_one({"key": "portal-ads"}, {"_id": 0, "key": 0})
    if saved is None:
        return {"ads": None}
    config = {key: value for key, value in saved.items() if key != "key"}
    return {"ads": config}


@api_router.get("/admin/portal-ads")
async def get_admin_portal_ads(_admin=Depends(require_super_admin)):
    saved = await db.platform_settings.find_one({"key": "portal-ads"}, {"_id": 0, "key": 0})
    if saved is None:
        return {"ads": None}
    config = {key: value for key, value in saved.items() if key != "key"}
    return {"ads": config}


@api_router.put("/admin/portal-ads")
async def update_admin_portal_ads(payload: PortalAdsConfigUpdate, _admin=Depends(require_super_admin)):
    config = payload.model_dump()
    await db.platform_settings.update_one(
        {"key": "portal-ads"},
        {"$set": {"key": "portal-ads", **config}},
        upsert=True,
    )
    await write_audit_log(_admin, "portal.ads.updated", "portal_ads", "portal", {
        "enabled_slots": [key for key, value in config.items() if key != "page" and value["enabled"]],
        "layout": config["page"]["layout"],
    })
    return {"ads": config}


@api_router.post("/admin/login")
async def admin_login(payload: AdminLogin):
    get_jwt_secret()
    admin_email = os.environ.get("ADMIN_EMAIL", "").strip().lower()
    password_hash = os.environ.get("ADMIN_PASSWORD_HASH", "").strip()
    site_accounts = get_site_admin_accounts()
    if not (admin_email and password_hash) and not site_accounts:
        raise HTTPException(status_code=503, detail="ADMIN_EMAIL dan ADMIN_PASSWORD_HASH belum dikonfigurasi.")

    email = payload.email.lower()
    account = get_configured_admin_account(email)
    if account is None:
        raise HTTPException(status_code=401, detail="Email atau kata sandi admin salah.")
    password_override = await db.admin_password_overrides.find_one(
        {"email": email},
        {"_id": 0, "password_hash": 1},
    )
    effective_password_hash = (
        password_override.get("password_hash")
        if password_override
        else account["password_hash"]
    )
    if not verify_admin_password(payload.password, effective_password_hash):
        raise HTTPException(status_code=401, detail="Email atau kata sandi admin salah.")

    return {
        "access_token": create_access_token(email, role="admin", scope=account["scope"]),
        "token_type": "bearer",
        "user": {"email": email, "role": "admin", "scope": account["scope"]},
    }


@api_router.post("/admin/password-reset/request")
async def request_admin_password_reset(payload: AdminPasswordResetRequest):
    settings = get_gmail_smtp_settings()
    secret = get_jwt_secret()
    await db.admin_password_reset_otps.create_index("email", unique=True)
    await db.admin_password_reset_otps.create_index("expires_at", expireAfterSeconds=0)

    email = str(payload.email).lower()
    now = datetime.now(timezone.utc)
    existing = await db.admin_password_reset_otps.find_one({"email": email})
    if (
        existing
        and existing.get("last_sent_at")
        and now - ensure_utc(existing["last_sent_at"]) < ADMIN_PASSWORD_RESET_RESEND_INTERVAL
    ):
        return {
            "message": "Jika email terdaftar, kode verifikasi telah dikirim. Periksa kotak masuk atau folder spam.",
        }

    if get_configured_admin_account(email):
        code = f"{secrets.randbelow(1_000_000):06d}"
        await send_admin_password_reset_email(email, code, settings)
        pending_reset = {
            "email": email,
            "code_hash": hmac.new(secret.encode("utf-8"), code.encode("ascii"), hashlib.sha256).hexdigest(),
            "attempts": 0,
            "last_sent_at": now,
            "expires_at": now + ADMIN_PASSWORD_RESET_CODE_LIFETIME,
        }
        await db.admin_password_reset_otps.replace_one(
            {"email": email},
            pending_reset,
            upsert=True,
        )

    return {
        "message": "Jika email terdaftar, kode verifikasi telah dikirim. Periksa kotak masuk atau folder spam.",
    }


@api_router.post("/admin/password-reset/confirm")
async def confirm_admin_password_reset(payload: AdminPasswordResetConfirmation):
    secret = get_jwt_secret()
    email = str(payload.email).lower()
    pending = await db.admin_password_reset_otps.find_one({"email": email})
    if pending is None:
        raise HTTPException(status_code=400, detail="Kode reset tidak valid atau sudah kedaluwarsa.")

    now = datetime.now(timezone.utc)
    if now >= ensure_utc(pending["expires_at"]):
        await db.admin_password_reset_otps.delete_one({"email": email})
        raise HTTPException(status_code=400, detail="Kode reset tidak valid atau sudah kedaluwarsa.")
    if pending.get("attempts", 0) >= ADMIN_PASSWORD_RESET_MAX_ATTEMPTS:
        await db.admin_password_reset_otps.delete_one({"email": email})
        raise HTTPException(status_code=429, detail="Batas percobaan kode reset tercapai. Minta kode baru.")

    expected_hash = hmac.new(
        secret.encode("utf-8"),
        payload.code.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(expected_hash, pending["code_hash"]):
        updated = await db.admin_password_reset_otps.find_one_and_update(
            {"email": email, "attempts": {"$lt": ADMIN_PASSWORD_RESET_MAX_ATTEMPTS}},
            {"$inc": {"attempts": 1}},
            return_document=ReturnDocument.AFTER,
        )
        if updated is None:
            await db.admin_password_reset_otps.delete_one({"email": email})
            raise HTTPException(status_code=429, detail="Batas percobaan kode reset tercapai. Minta kode baru.")
        raise HTTPException(status_code=400, detail="Kode reset tidak valid atau sudah kedaluwarsa.")

    if get_configured_admin_account(email) is None:
        await db.admin_password_reset_otps.delete_one({"email": email})
        raise HTTPException(status_code=400, detail="Akun admin tidak lagi tersedia untuk pemulihan.")

    password_hash = bcrypt.hashpw(
        payload.new_password.encode("utf-8"),
        bcrypt.gensalt(),
    ).decode("utf-8")
    await db.admin_password_overrides.update_one(
        {"email": email},
        {"$set": {"email": email, "password_hash": password_hash, "updated_at": now}},
        upsert=True,
    )
    await db.admin_password_reset_otps.delete_one({"email": email})
    return {"message": "Kata sandi admin berhasil diperbarui. Silakan masuk dengan kata sandi baru."}


@api_router.get("/billing/config")
async def get_public_billing_config():
    config = await get_billing_config()
    return {
        "plans": config["plans"],
        "payment_methods": [method for method in config["payment_methods"] if method.get("enabled", True)],
        "gateway_ready": bool(os.environ.get("MIDTRANS_SERVER_KEY", "").strip()),
    }


@api_router.post("/public/contact-tickets")
async def create_public_contact_ticket(payload: PublicContactTicketCreate):
    settings = get_gmail_smtp_settings()
    await reserve_contact_ticket_submission(str(payload.email))
    ticket_id = f"NI-{datetime.now(timezone.utc):%Y%m%d}-{secrets.token_hex(4).upper()}"
    await send_contact_ticket_emails(payload, ticket_id, settings)
    return {"ticket_id": ticket_id, "status": "sent"}


@api_router.get("/admin/billing/config")
async def get_admin_billing_config(_admin=Depends(require_admin)):
    config = await get_billing_config()
    return {**config, "gateway_ready": bool(os.environ.get("MIDTRANS_SERVER_KEY", "").strip())}


@api_router.put("/admin/billing/config")
async def update_admin_billing_config(payload: BillingConfigUpdate, _admin=Depends(require_admin)):
    config = payload.model_dump()
    config["schema_version"] = 6
    previous_config = await get_billing_config()
    previous_plans = {plan["id"]: plan for plan in previous_config["plans"]}
    default_plans = {plan["id"]: plan for plan in DEFAULT_BILLING_CONFIG["plans"]}
    entitlement_fields = (
        "bulk_upload_enabled",
        "max_recipients",
        "reseller_enabled",
        "max_resellers",
        "max_reseller_customers",
        "reseller_max_markup_percent",
        "reseller_commission_percent",
    )
    for incoming_plan, plan in zip(payload.plans, config["plans"]):
        previous_plan = previous_plans.get(plan["id"])
        default_plan = default_plans.get(plan["id"], {})
        for field in entitlement_fields:
            if field not in incoming_plan.model_fields_set:
                plan[field] = (previous_plan or {}).get(field, default_plan.get(field, getattr(incoming_plan, field)))
        if previous_plan is None:
            continue
        old_quota_feature = f"{previous_plan['max_invitations']} undangan aktif"
        if old_quota_feature in plan["features"]:
            plan["features"] = [
                f"{plan['max_invitations']} undangan aktif" if feature == old_quota_feature else feature
                for feature in plan["features"]
            ]
    plan_ids = [plan["id"] for plan in config["plans"]]
    method_ids = [method["id"] for method in config["payment_methods"]]
    if len(plan_ids) != len(set(plan_ids)) or len(method_ids) != len(set(method_ids)):
        raise HTTPException(status_code=422, detail="ID paket dan metode pembayaran harus unik.")
    plan_by_id = {plan["id"]: plan for plan in config["plans"]}
    for combination in config["affiliate_combinations"]:
        if "basic" not in plan_by_id or "premium" not in plan_by_id or "business" not in plan_by_id:
            raise HTTPException(status_code=422, detail="Paket Basic, Premium, dan Business wajib tersedia untuk aturan affiliate.")
    await db.platform_settings.update_one(
        {"key": "billing"},
        {"$set": config},
        upsert=True,
    )
    await write_audit_log(_admin, "billing.config.updated", "billing_config", "billing", {
        "plans": [{
            "id": plan["id"],
            "price": plan["price"],
            "duration_days": plan["duration_days"],
            "max_invitations": plan["max_invitations"],
            "reseller_enabled": plan["reseller_enabled"],
            "reseller_commission_percent": plan["reseller_commission_percent"],
        } for plan in config["plans"]],
    })
    return {**config, "gateway_ready": bool(os.environ.get("MIDTRANS_SERVER_KEY"))}


@api_router.get("/admin/demo-accounts")
async def list_demo_accounts(_admin=Depends(require_admin)):
    accounts = await db.users.find(
        {"is_demo": True},
        {"_id": 0, "password_hash": 0},
    ).sort("created_at", -1).to_list(length=500)
    now = datetime.now(timezone.utc)
    return [{
        "id": account["id"],
        "full_name": account["full_name"],
        "email": account["email"],
        "plan_id": account["demo_plan_id"],
        "demo_until": account["demo_until"],
        "expired": datetime.fromisoformat(account["demo_until"]) <= now,
        "created_at": account.get("created_at"),
    } for account in accounts]


@api_router.get("/admin/affiliate-accounts")
async def list_admin_affiliate_accounts(_admin=Depends(require_admin)):
    affiliates = await db.users.find(
        {"role": "affiliate"},
        {"_id": 0, "password_hash": 0},
    ).sort("created_at", -1).to_list(length=1000)
    results = []
    for affiliate in affiliates:
        owner = await db.users.find_one(
            {"id": affiliate.get("owner_id")},
            {"_id": 0, "password_hash": 0},
        ) if affiliate.get("owner_id") else None
        results.append({
            **dashboard_account_view(affiliate),
            "owner_name": owner.get("full_name", "Pemilik tidak tersedia") if owner else "Pemilik tidak tersedia",
            "owner_email": owner.get("email", "") if owner else "",
            "basic_quota": affiliate.get("basic_quota", 0),
            "premium_quota": affiliate.get("premium_quota", 0),
            "basic_used": await db.invitations.count_documents({"affiliate_id": affiliate["id"], "plan_id": "basic"}),
            "premium_used": await db.invitations.count_documents({"affiliate_id": affiliate["id"], "plan_id": "premium"}),
            "invitation_count": await db.invitations.count_documents({"affiliate_id": affiliate["id"]}),
            "ad_title": affiliate.get("ad_title", ""),
            "ad_description": affiliate.get("ad_description", ""),
            "ad_url": affiliate.get("ad_url", ""),
            "ad_image": affiliate.get("ad_image", ""),
            "ad_active": affiliate.get("ad_active", False),
            "created_at": affiliate.get("created_at"),
        })
    return results


@api_router.patch("/admin/affiliate-accounts/{affiliate_id}")
async def update_admin_affiliate_account(
    affiliate_id: str,
    payload: AdminAffiliateUpdate,
    _admin=Depends(require_admin),
):
    affiliate = await db.users.find_one(
        {"id": affiliate_id, "role": "affiliate"},
        {"_id": 0, "password_hash": 0},
    )
    if affiliate is None:
        raise HTTPException(status_code=404, detail="Affiliate tidak ditemukan.")
    updates = payload.model_dump(exclude_unset=True)
    next_active = updates.get("active", affiliate.get("active", True))
    next_ad_active = False if next_active is False else updates.get("ad_active", affiliate.get("ad_active", False))
    next_ad_title = updates.get("ad_title", affiliate.get("ad_title", ""))
    next_ad_url = updates.get("ad_url", affiliate.get("ad_url", ""))
    if next_ad_active and (not next_active or not (next_ad_title or "").strip() or not (next_ad_url or "").strip()):
        raise HTTPException(status_code=409, detail="Affiliate harus aktif dan iklan harus memiliki judul serta link sebelum ditayangkan.")
    if updates.get("active") is False:
        updates["ad_active"] = False
    updates["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.users.update_one(
        {"id": affiliate_id, "role": "affiliate"},
        {"$set": updates},
    )
    return {"id": affiliate_id, **updates}


@api_router.post("/admin/demo-accounts")
async def create_demo_account(payload: DemoAccountCreate, _admin=Depends(require_admin)):
    config = await get_billing_config()
    plan = next((item for item in config["plans"] if item["id"] == payload.plan_id), None)
    if plan is None:
        raise HTTPException(status_code=422, detail="Paket demo tidak tersedia.")
    selected_combination = None
    if plan.get("reseller_enabled"):
        selected_combination = next(
            (item for item in config["affiliate_combinations"] if item["id"] == payload.combination_id),
            None,
        )
        if selected_combination is None:
            raise HTTPException(status_code=422, detail="Pilih kombinasi kuota reseller untuk paket demo ini.")
    elif payload.combination_id:
        raise HTTPException(status_code=422, detail="Kombinasi reseller hanya tersedia pada paket yang mengaktifkan reseller.")

    email = str(payload.email).lower()
    await db.users.create_index("email", unique=True)
    if await db.users.find_one({"email": email}, {"_id": 1}):
        raise HTTPException(status_code=409, detail="Email sudah terdaftar.")
    now = datetime.now(timezone.utc)
    demo_until = now + timedelta(days=payload.duration_days, hours=payload.duration_hours)
    user = {
        "id": str(uuid.uuid4()),
        "full_name": payload.full_name.strip(),
        "email": email,
        "password_hash": bcrypt.hashpw(payload.password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8"),
        "role": "user",
        "active": True,
        "is_demo": True,
        "demo_plan_id": plan["id"],
        "demo_until": demo_until.isoformat(),
        "created_at": now.isoformat(),
    }
    await db.users.create_index("id", unique=True)
    try:
        await db.users.insert_one(user)
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="Email sudah terdaftar.") from None

    if selected_combination:
        await db.affiliate_programs.create_index("owner_id", unique=True)
        await db.affiliate_programs.insert_one({
            "owner_id": user["id"],
            "combination_id": selected_combination["id"],
            "combination": {
                "id": selected_combination["id"],
                "name": selected_combination["name"],
                "basic": selected_combination["basic"],
                "premium": selected_combination["premium"],
            },
            "updated_at": now.isoformat(),
        })
    return {
        "id": user["id"],
        "full_name": user["full_name"],
        "email": user["email"],
        "plan_id": user["demo_plan_id"],
        "demo_until": user["demo_until"],
    }


@api_router.post("/auth/register")
async def register_user(payload: UserRegistration):
    secret = get_jwt_secret()
    email = str(payload.email).lower()
    await db.users.create_index("email", unique=True)
    if await db.users.find_one({"email": email}, {"_id": 1}):
        raise HTTPException(status_code=409, detail="Email sudah terdaftar.")

    await db.registration_otps.create_index("email", unique=True)
    await db.registration_otps.create_index("expires_at", expireAfterSeconds=0)
    existing = await db.registration_otps.find_one({"email": email})
    now = datetime.now(timezone.utc)
    if existing and existing.get("last_sent_at") and now - ensure_utc(existing["last_sent_at"]) < timedelta(seconds=60):
        raise HTTPException(status_code=429, detail="Tunggu 60 detik sebelum meminta kode OTP baru.")

    code = f"{secrets.randbelow(1_000_000):06d}"
    pending_registration = {
        "email": email,
        "full_name": payload.full_name.strip(),
        "password_hash": bcrypt.hashpw(payload.password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8"),
        "code_hash": hmac.new(secret.encode("utf-8"), code.encode("ascii"), hashlib.sha256).hexdigest(),
        "attempts": 0,
        "last_sent_at": now,
        "expires_at": now + timedelta(minutes=10),
    }
    await send_registration_code_email(email, pending_registration["full_name"], code)
    await db.registration_otps.replace_one({"email": email}, pending_registration, upsert=True)
    return {"message": "Kode OTP telah dikirim ke email Anda. Periksa kotak masuk atau folder spam."}


@api_router.post("/auth/register/resend")
async def resend_registration_code(payload: RegistrationCodeResend):
    secret = get_jwt_secret()
    email = str(payload.email).lower()
    pending = await db.registration_otps.find_one({"email": email})
    if pending is None:
        raise HTTPException(status_code=404, detail="Pendaftaran belum dimulai. Isi formulir daftar untuk meminta kode OTP.")

    now = datetime.now(timezone.utc)
    if now - ensure_utc(pending["last_sent_at"]) < timedelta(seconds=60):
        raise HTTPException(status_code=429, detail="Tunggu 60 detik sebelum meminta kode OTP baru.")

    code = f"{secrets.randbelow(1_000_000):06d}"
    pending.update({
        "code_hash": hmac.new(secret.encode("utf-8"), code.encode("ascii"), hashlib.sha256).hexdigest(),
        "attempts": 0,
        "last_sent_at": now,
        "expires_at": now + timedelta(minutes=10),
    })
    await send_registration_code_email(email, pending["full_name"], code)
    await db.registration_otps.replace_one({"email": email}, pending, upsert=True)
    return {"message": "Kode OTP baru telah dikirim ke email Anda."}


@api_router.post("/auth/register/verify")
async def verify_registration_code(payload: RegistrationCodeVerification):
    secret = get_jwt_secret()
    email = str(payload.email).lower()
    pending = await db.registration_otps.find_one({"email": email})
    if pending is None:
        raise HTTPException(status_code=400, detail="Kode OTP tidak ditemukan. Silakan mulai pendaftaran kembali.")

    now = datetime.now(timezone.utc)
    if ensure_utc(pending["expires_at"]) <= now:
        await db.registration_otps.delete_one({"email": email})
        raise HTTPException(status_code=400, detail="Kode OTP sudah kedaluwarsa. Minta kode baru untuk melanjutkan.")
    if pending["attempts"] >= 5:
        await db.registration_otps.delete_one({"email": email})
        raise HTTPException(status_code=429, detail="Batas percobaan OTP tercapai. Mulai pendaftaran kembali.")

    submitted_hash = hmac.new(secret.encode("utf-8"), payload.code.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(submitted_hash, pending["code_hash"]):
        failed_attempt = await db.registration_otps.find_one_and_update(
            {"email": email, "attempts": {"$lt": 5}},
            {"$inc": {"attempts": 1}},
            return_document=ReturnDocument.AFTER,
        )
        if failed_attempt is None:
            await db.registration_otps.delete_one({"email": email})
            raise HTTPException(status_code=429, detail="Batas percobaan OTP tercapai. Mulai pendaftaran kembali.")
        raise HTTPException(status_code=400, detail="Kode OTP salah.")

    user = {
        "id": str(uuid.uuid4()),
        "full_name": pending["full_name"],
        "email": email,
        "password_hash": pending["password_hash"],
        "role": "user",
        "active": True,
        "email_verified": True,
        "created_at": now.isoformat(),
    }
    try:
        await db.users.insert_one(user)
    except DuplicateKeyError:
        await db.registration_otps.delete_one({"email": email})
        raise HTTPException(status_code=409, detail="Email sudah terdaftar.") from None
    await db.registration_otps.delete_one({"email": email})

    return {
        "access_token": create_access_token(user["id"]),
        "token_type": "bearer",
        "user": public_user(user),
    }


@api_router.post("/auth/login")
async def login_user(payload: UserLogin):
    get_jwt_secret()
    email = str(payload.email).lower()
    user = await db.users.find_one({"email": email})
    if user is None or not bcrypt.checkpw(payload.password.encode("utf-8"), user["password_hash"].encode("utf-8")):
        raise HTTPException(status_code=401, detail="Email atau kata sandi salah.")

    if test_account_access_expired(user):
        raise HTTPException(status_code=403, detail="Masa akses akun tester sudah berakhir.")
    if user.get("role") in {"dashboard_admin", "affiliate"} and not user.get("active", True):
        raise HTTPException(status_code=403, detail="Akses akun sudah dinonaktifkan pemilik.")
    if await demo_account_expired(user):
        raise HTTPException(status_code=403, detail="Masa akun demo sudah berakhir.")

    return {
        "access_token": create_access_token(user["id"]),
        "token_type": "bearer",
        "user": public_user(user),
    }


@api_router.get("/auth/me")
async def get_account(current_user: dict = Depends(get_current_user)):
    return {"user": public_user(current_user)}


def dashboard_account_view(user):
    return {
        "id": user["id"],
        "full_name": user["full_name"],
        "email": user["email"],
        "active": user.get("active", True),
        "created_at": user.get("created_at"),
    }


@api_router.get("/dashboard-admins")
async def list_dashboard_admins(current_user=Depends(get_current_user)):
    if current_user.get("role") in {"dashboard_admin", "affiliate"}:
        raise HTTPException(status_code=403, detail="Hanya pemilik akun yang dapat mengelola admin dashboard.")
    config = await get_billing_config()
    admins = await db.users.find(
        {"owner_id": current_user["id"], "role": "dashboard_admin"},
        {"_id": 0, "password_hash": 0},
    ).to_list(length=3)
    return {"eligible": await has_active_invitation_package(current_user["id"]),
            "max_admins": config["dashboard_admin_limit"], "admins": [dashboard_account_view(item) for item in admins]}


@api_router.post("/dashboard-admins")
async def create_dashboard_admin(payload: DashboardAdminCreate, current_user=Depends(get_current_user)):
    await require_dashboard_owner(current_user)
    config = await get_billing_config()
    if not await has_active_invitation_package(current_user["id"]):
        raise HTTPException(status_code=403, detail="Admin tambahan tersedia setelah paket undangan aktif.")
    await db.users.create_index("email", unique=True)
    current_count = await db.users.count_documents({"owner_id": current_user["id"], "role": "dashboard_admin"})
    if current_count >= config["dashboard_admin_limit"]:
        raise HTTPException(status_code=409, detail="Batas admin dashboard sudah tercapai.")
    email = str(payload.email).lower()
    if await db.users.find_one({"email": email}, {"_id": 1}):
        raise HTTPException(status_code=409, detail="Email sudah terdaftar.")
    user = {
        "id": str(uuid.uuid4()),
        "full_name": payload.full_name.strip(),
        "email": email,
        "password_hash": bcrypt.hashpw(payload.password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8"),
        "role": "dashboard_admin",
        "owner_id": current_user["id"],
        "active": True,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    try:
        await db.users.insert_one(user)
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="Email sudah terdaftar.") from None
    return dashboard_account_view(user)


@api_router.patch("/dashboard-admins/{manager_id}")
async def update_dashboard_admin(manager_id: str, payload: AffiliateUpdate, current_user=Depends(get_current_user)):
    await require_dashboard_owner(current_user)
    if payload.active is None or payload.model_fields_set != {"active"}:
        raise HTTPException(status_code=422, detail="Ubah hanya status aktif admin dashboard.")
    result = await db.users.update_one(
        {"id": manager_id, "owner_id": current_user["id"], "role": "dashboard_admin"},
        {"$set": {"active": payload.active}},
    )
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Admin dashboard tidak ditemukan.")
    manager = await db.users.find_one({"id": manager_id}, {"_id": 0, "password_hash": 0})
    return dashboard_account_view(manager)


@api_router.get("/affiliate-program")
async def get_affiliate_program(current_user=Depends(get_current_user)):
    entitlements = await active_reseller_entitlements(current_user)
    if not entitlements:
        return {"eligible": False, "program": None, "affiliates": []}
    config = await get_billing_config()
    program = await db.affiliate_programs.find_one({"owner_id": current_user["id"]}, {"_id": 0})
    combinations = config["affiliate_combinations"]
    saved_combination = (program or {}).get("combination")
    if saved_combination:
        combinations = [item for item in combinations if item["id"] != saved_combination["id"]]
        combinations = combinations + [saved_combination]
    affiliate_docs = await db.users.find(
        {"owner_id": current_user["id"], "role": "affiliate"},
        {"_id": 0, "password_hash": 0},
    ).to_list(length=500)
    affiliates = []
    for affiliate in affiliate_docs:
        affiliate_invitations = await db.invitations.count_documents({"affiliate_id": affiliate["id"]})
        affiliates.append({
            **dashboard_account_view(affiliate),
            "basic_quota": affiliate.get("basic_quota", 0),
            "premium_quota": affiliate.get("premium_quota", 0),
            "basic_used": await db.invitations.count_documents({"affiliate_id": affiliate["id"], "plan_id": "basic"}),
            "premium_used": await db.invitations.count_documents({"affiliate_id": affiliate["id"], "plan_id": "premium"}),
            "invitation_count": affiliate_invitations,
        })
    return {
        "eligible": True,
        "max_resellers": max(item.get("max_resellers", 0) for item in entitlements),
        "program": program,
        "combinations": combinations,
        "affiliates": affiliates,
    }


@api_router.put("/affiliate-program")
async def select_affiliate_combination(payload: AffiliateProgramUpdate, current_user=Depends(get_current_user)):
    if not await require_business_owner(current_user):
        raise HTTPException(status_code=403, detail="Program reseller tidak tersedia pada paket aktif.")
    config = await get_billing_config()
    combination = next((item for item in config["affiliate_combinations"] if item["id"] == payload.combination_id), None)
    if combination is None:
        raise HTTPException(status_code=422, detail="Kombinasi kuota affiliate tidak tersedia.")
    saved_program = await db.affiliate_programs.find_one({"owner_id": current_user["id"]}, {"_id": 0})
    if saved_program:
        if saved_program.get("combination_id") != combination["id"]:
            raise HTTPException(status_code=409, detail="Kombinasi affiliate sudah dikunci dan tidak dapat diubah.")
        if not saved_program.get("combination"):
            saved_program["combination"] = {
                "id": combination["id"],
                "name": combination["name"],
                "basic": combination["basic"],
                "premium": combination["premium"],
            }
            await db.affiliate_programs.update_one(
                {"owner_id": current_user["id"]},
                {"$set": {"combination": saved_program["combination"]}},
            )
        return saved_program
    program = {
        "owner_id": current_user["id"],
        "combination_id": combination["id"],
        "combination": {
            "id": combination["id"],
            "name": combination["name"],
            "basic": combination["basic"],
            "premium": combination["premium"],
        },
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.affiliate_programs.create_index("owner_id", unique=True)
    try:
        await db.affiliate_programs.insert_one(program)
    except DuplicateKeyError:
        saved_program = await db.affiliate_programs.find_one({"owner_id": current_user["id"]}, {"_id": 0})
        if saved_program and saved_program.get("combination_id") == combination["id"]:
            return saved_program
        raise HTTPException(status_code=409, detail="Kombinasi affiliate sudah dikunci dan tidak dapat diubah.") from None
    return program


@api_router.post("/affiliates")
async def create_affiliate(payload: AffiliateCreate, current_user=Depends(get_current_user)):
    entitlements = await active_reseller_entitlements(current_user)
    if not entitlements:
        raise HTTPException(status_code=403, detail="Fitur reseller tidak tersedia pada paket aktif.")
    max_resellers = max(item.get("max_resellers", 0) for item in entitlements)
    if max_resellers < 1:
        raise HTTPException(status_code=409, detail="Batas akun reseller untuk paket aktif adalah nol.")
    config = await get_billing_config()
    program = await db.affiliate_programs.find_one({"owner_id": current_user["id"]}, {"_id": 0})
    combination = (program or {}).get("combination") or next(
        (item for item in config["affiliate_combinations"] if program and item["id"] == program.get("combination_id")),
        None,
    )
    if combination is None:
        raise HTTPException(status_code=409, detail="Pilih kombinasi kuota affiliate terlebih dahulu.")
    affiliates = await db.users.find(
        {"owner_id": current_user["id"], "role": "affiliate"},
        {"_id": 0, "basic_quota": 1, "premium_quota": 1},
    ).to_list(length=500)
    if len(affiliates) >= max_resellers:
        raise HTTPException(status_code=409, detail="Batas akun reseller paket aktif sudah tercapai.")
    if sum(item.get("basic_quota", 0) for item in affiliates) + payload.basic_quota > combination["basic"]:
        raise HTTPException(status_code=409, detail="Kuota Basic affiliate melebihi batas kombinasi Business.")
    if sum(item.get("premium_quota", 0) for item in affiliates) + payload.premium_quota > combination["premium"]:
        raise HTTPException(status_code=409, detail="Kuota Premium affiliate melebihi batas kombinasi Business.")
    email = str(payload.email).lower()
    await db.users.create_index("email", unique=True)
    if await db.users.find_one({"email": email}, {"_id": 1}):
        raise HTTPException(status_code=409, detail="Email sudah terdaftar.")
    affiliate = {
        "id": str(uuid.uuid4()),
        "full_name": payload.full_name.strip(),
        "email": email,
        "password_hash": bcrypt.hashpw(payload.password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8"),
        "role": "affiliate",
        "owner_id": current_user["id"],
        "active": True,
        "basic_quota": payload.basic_quota,
        "premium_quota": payload.premium_quota,
        "ad_title": "",
        "ad_description": "",
        "ad_url": "",
        "ad_image": "",
        "ad_active": False,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.users.create_index("id", unique=True)
    try:
        await db.users.insert_one(affiliate)
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="Email sudah terdaftar.") from None
    return dashboard_account_view(affiliate) | {
        "basic_quota": affiliate["basic_quota"],
        "premium_quota": affiliate["premium_quota"],
    }


@api_router.patch("/affiliates/{affiliate_id}")
async def update_affiliate(affiliate_id: str, payload: AffiliateUpdate, current_user=Depends(get_current_user)):
    if not await require_business_owner(current_user):
        raise HTTPException(status_code=403, detail="Pengelolaan reseller tidak tersedia pada paket aktif.")
    updates = payload.model_dump(exclude_unset=True)
    affiliate = await db.users.find_one(
        {"id": affiliate_id, "owner_id": current_user["id"], "role": "affiliate"},
        {"_id": 0, "password_hash": 0},
    )
    if affiliate is None:
        raise HTTPException(status_code=404, detail="Affiliate tidak ditemukan.")
    config = await get_billing_config()
    program = await db.affiliate_programs.find_one({"owner_id": current_user["id"]}, {"_id": 0})
    combination = (program or {}).get("combination") or next(
        (item for item in config["affiliate_combinations"] if program and item["id"] == program.get("combination_id")),
        None,
    )
    if combination is None:
        raise HTTPException(status_code=409, detail="Pilih kombinasi kuota affiliate terlebih dahulu.")
    affiliates = await db.users.find(
        {"owner_id": current_user["id"], "role": "affiliate", "id": {"$ne": affiliate_id}},
        {"_id": 0, "basic_quota": 1, "premium_quota": 1},
    ).to_list(length=500)
    basic_quota = updates.get("basic_quota", affiliate.get("basic_quota", 0))
    premium_quota = updates.get("premium_quota", affiliate.get("premium_quota", 0))
    if sum(item.get("basic_quota", 0) for item in affiliates) + basic_quota > combination["basic"]:
        raise HTTPException(status_code=409, detail="Kuota Basic affiliate melebihi batas kombinasi Business.")
    if sum(item.get("premium_quota", 0) for item in affiliates) + premium_quota > combination["premium"]:
        raise HTTPException(status_code=409, detail="Kuota Premium affiliate melebihi batas kombinasi Business.")
    if basic_quota < await db.invitations.count_documents({"affiliate_id": affiliate_id, "plan_id": "basic"}) or premium_quota < await db.invitations.count_documents({"affiliate_id": affiliate_id, "plan_id": "premium"}):
        raise HTTPException(status_code=409, detail="Kuota tidak boleh lebih rendah dari jumlah undangan yang sudah dibuat.")
    if updates.get("active") is False:
        updates["ad_active"] = False
    updates["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.users.update_one({"id": affiliate_id}, {"$set": updates})
    updated = await db.users.find_one({"id": affiliate_id}, {"_id": 0, "password_hash": 0})
    return dashboard_account_view(updated) | {key: updated.get(key) for key in ("basic_quota", "premium_quota")}


async def require_reseller_seller(user: dict):
    if user.get("role") != "affiliate" or not user.get("active", True):
        raise HTTPException(status_code=403, detail="Fitur penjualan hanya tersedia untuk akun reseller aktif.")
    owner = await db.users.find_one({"id": user.get("owner_id")}, {"_id": 0, "password_hash": 0})
    if owner is None:
        raise HTTPException(status_code=403, detail="Akun pemilik reseller tidak ditemukan.")
    entitlements = await active_reseller_entitlements(owner)
    if not entitlements:
        raise HTTPException(status_code=403, detail="Hak reseller pemilik tidak aktif.")
    return owner, entitlements


def reseller_order_public(order: dict):
    return {
        "id": order["id"],
        "order_id": order["order_id"],
        "customer_name": order["customer_name"],
        "customer_email": order["customer_email"],
        "customer_phone": order["customer_phone"],
        "plan_id": order["plan_id"],
        "plan_name": order["plan_name"],
        "base_price": order["base_price"],
        "selling_price": order["selling_price"],
        "commission_amount": order["commission_amount"],
        "commission_percent": order["commission_percent"],
        "status": order["status"],
        "redirect_url": order.get("redirect_url"),
        "created_at": order["created_at"],
        "paid_at": order.get("paid_at"),
    }


@api_router.get("/reseller/dashboard")
async def get_reseller_dashboard(current_user=Depends(get_current_user)):
    _, entitlements = await require_reseller_seller(current_user)
    orders = await db.reseller_orders.find(
        {"reseller_id": current_user["id"]},
        {"_id": 0},
    ).sort("created_at", -1).to_list(length=500)
    customers = await db.reseller_customers.find(
        {"reseller_id": current_user["id"]},
        {"_id": 0, "reseller_id": 0},
    ).sort("created_at", -1).to_list(length=500)
    commissions = await db.reseller_commissions.find(
        {"reseller_id": current_user["id"]},
        {"_id": 0},
    ).sort("created_at", -1).to_list(length=500)
    return {
        "customers": customers,
        "orders": [reseller_order_public(order) for order in orders],
        "commissions": commissions,
        "max_customers": max(item.get("max_reseller_customers", 0) for item in entitlements),
        "max_markup_percent": max(item.get("reseller_max_markup_percent", 0) for item in entitlements),
        "commission_percent": max(item.get("reseller_commission_percent", 0) for item in entitlements),
        "sales_enabled": any(item.get("max_reseller_customers", 0) > 0 for item in entitlements),
    }


@api_router.post("/reseller/orders")
async def create_reseller_order(payload: ResellerOrderCreate, current_user=Depends(get_current_user)):
    owner, entitlements = await require_reseller_seller(current_user)
    if not any(item.get("max_reseller_customers", 0) > 0 for item in entitlements):
        raise HTTPException(status_code=403, detail="Penjualan kepada pelanggan belum diaktifkan pada paket pemilik.")
    billing = await get_billing_config()
    plan = next(
        (item for item in billing["plans"] if item["id"] == payload.plan_id and item.get("enabled", True)),
        None,
    )
    if plan is None:
        raise HTTPException(status_code=422, detail="Paket yang ditawarkan tidak tersedia.")
    used_quota = await db.invitations.count_documents({"affiliate_id": current_user["id"], "plan_id": plan["id"]})
    quota = int(current_user.get(f"{plan['id']}_quota", 0))
    if used_quota >= quota:
        raise HTTPException(status_code=409, detail=f"Kuota paket {plan['name']} reseller sudah habis.")
    max_customers = max(item.get("max_reseller_customers", 0) for item in entitlements)
    customer_email = str(payload.customer_email).lower()
    customer = await db.reseller_customers.find_one(
        {"reseller_id": current_user["id"], "email": customer_email},
        {"_id": 0},
    )
    if customer is None:
        customer_count = await db.reseller_customers.count_documents({"reseller_id": current_user["id"]})
        if customer_count >= max_customers:
            raise HTTPException(status_code=409, detail="Batas pelanggan reseller pada paket aktif sudah tercapai.")

    max_markup_percent = max(item.get("reseller_max_markup_percent", 0) for item in entitlements)
    commission_percent = max(item.get("reseller_commission_percent", 0) for item in entitlements)
    max_price = int(plan["price"] * (100 + max_markup_percent) / 100)
    if not plan["price"] <= payload.selling_price <= max_price:
        raise HTTPException(
            status_code=422,
            detail=f"Harga jual harus di antara Rp {plan['price']:,} dan Rp {max_price:,}.",
        )
    if not os.environ.get("MIDTRANS_SERVER_KEY"):
        raise HTTPException(status_code=503, detail="Checkout penjualan reseller belum tersedia: konfigurasi Midtrans belum lengkap.")
    if not any(method.get("provider") == "midtrans" and method.get("enabled") for method in billing["payment_methods"]):
        raise HTTPException(status_code=503, detail="Checkout Midtrans sedang dinonaktifkan oleh Super Admin.")

    order_id = f"RS-{uuid.uuid4().hex[:18].upper()}"
    payment_id = str(uuid.uuid4())
    reseller_order_id = str(uuid.uuid4())
    invitation_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    phone_digits = re.sub(r"\D", "", payload.customer_phone)
    if phone_digits.startswith("00"):
        phone_digits = phone_digits[2:]
    elif phone_digits.startswith("0"):
        phone_digits = f"62{phone_digits[1:]}"
    elif phone_digits.startswith("8"):
        phone_digits = f"62{phone_digits}"
    if not 8 <= len(phone_digits) <= 15:
        raise HTTPException(status_code=422, detail="Nomor WhatsApp pelanggan tidak valid.")

    payment = {
        "id": payment_id,
        "order_id": order_id,
        "owner_id": current_user["id"],
        "sales_owner_id": owner["id"],
        "affiliate_id": current_user["id"],
        "invitation_id": invitation_id,
        "plan_id": plan["id"],
        "plan_name": plan["name"],
        "duration_days": plan["duration_days"],
        "amount": payload.selling_price,
        "base_amount": plan["price"],
        "payment_method": "Midtrans checkout reseller",
        "provider": "midtrans",
        "order_type": "reseller",
        "reseller_order_id": reseller_order_id,
        "status": "pending",
        "created_at": now.isoformat(),
        "expires_at": (now + timedelta(hours=24)).isoformat(),
    }
    invitation = {
        "id": invitation_id,
        "owner_id": owner["id"],
        "sales_owner_id": owner["id"],
        "created_by": current_user["id"],
        "affiliate_id": current_user["id"],
        "customer_email": customer_email,
        "customer_name": payload.customer_name.strip(),
        "plan_id": plan["id"],
        "title": f"Undangan {payload.customer_name.strip()}",
        "slug": slugify(f"{payload.customer_name}-{uuid.uuid4().hex[:7]}"),
        "content": {},
        "status": "draft",
        "payment_id": payment_id,
        "pending_payment_id": payment_id,
        "package_entitlements": package_entitlements(plan),
        "created_at": now.isoformat(),
        "updated_at": now.isoformat(),
    }
    redirect_url = await create_midtrans_transaction(
        payment,
        {"full_name": payload.customer_name.strip(), "email": customer_email},
        f"+{phone_digits}",
    )
    payment["redirect_url"] = redirect_url
    order = {
        "id": reseller_order_id,
        "order_id": order_id,
        "payment_id": payment_id,
        "owner_id": owner["id"],
        "reseller_id": current_user["id"],
        "customer_id": customer["id"] if customer else str(uuid.uuid4()),
        "customer_name": payload.customer_name.strip(),
        "customer_email": customer_email,
        "customer_phone": f"+{phone_digits}",
        "invitation_id": invitation_id,
        "plan_id": plan["id"],
        "plan_name": plan["name"],
        "base_price": plan["price"],
        "selling_price": payload.selling_price,
        "markup_percent": max_markup_percent,
        "commission_percent": commission_percent,
        "commission_amount": int(plan["price"] * commission_percent / 100),
        "duration_days": plan["duration_days"],
        "status": "pending",
        "redirect_url": redirect_url,
        "created_at": now.isoformat(),
    }
    await db.invitations.create_index("slug", unique=True)
    await db.reseller_customers.create_index([("reseller_id", 1), ("email", 1)], unique=True)
    await db.reseller_orders.create_index("order_id", unique=True)
    await db.reseller_commissions.create_index("payment_id", unique=True)
    if customer is None:
        customer = {
            "id": order["customer_id"],
            "owner_id": owner["id"],
            "reseller_id": current_user["id"],
            "full_name": order["customer_name"],
            "email": customer_email,
            "phone": order["customer_phone"],
            "created_at": now.isoformat(),
            "updated_at": now.isoformat(),
        }
        try:
            await db.reseller_customers.insert_one(customer)
        except DuplicateKeyError:
            customer = await db.reseller_customers.find_one(
                {"reseller_id": current_user["id"], "email": customer_email},
                {"_id": 0},
            )
            if customer is None:
                raise
            order["customer_id"] = customer["id"]
    await db.invitations.insert_one(invitation)
    await db.payment_orders.insert_one(payment)
    await db.reseller_orders.insert_one(order)
    await write_audit_log(current_user, "reseller.order.created", "reseller_order", reseller_order_id, {
        "order_id": order_id,
        "plan_id": plan["id"],
        "selling_price": payload.selling_price,
    })
    return reseller_order_public(order)


@api_router.get("/public/advertisements")
async def list_public_advertisements():
    ads = await db.users.find(
        {"role": "affiliate", "active": True, "ad_active": True, "ad_title": {"$ne": ""}, "ad_url": {"$ne": ""}},
        {"_id": 0, "id": 1, "owner_id": 1, "full_name": 1, "ad_title": 1, "ad_description": 1, "ad_url": 1, "ad_image": 1},
    ).to_list(length=24)
    results = []
    owner_eligibility = {}
    for item in ads:
        owner_id = item.get("owner_id")
        if owner_id not in owner_eligibility:
            owner = await db.users.find_one({"id": owner_id}, {"_id": 0, "password_hash": 0}) if owner_id else None
            owner_eligibility[owner_id] = bool(owner and await require_business_owner(owner))
        if not owner_eligibility[owner_id]:
            continue
        url = urlparse(item["ad_url"])
        image = urlparse(item.get("ad_image", ""))
        if url.scheme not in {"http", "https"} or not url.netloc:
            continue
        if item.get("ad_image") and (image.scheme not in {"http", "https"} or not image.netloc):
            continue
        results.append({
            "id": item["id"],
            "title": item["ad_title"],
            "description": item.get("ad_description", ""),
            "url": item["ad_url"],
            "image": item.get("ad_image", ""),
            "advertiser": item["full_name"],
        })
    return results


@api_router.post("/invitations")
async def create_invitation(payload: InvitationCreate, current_user=Depends(get_current_user)):
    config = await get_billing_config()
    plan = next((
        item for item in config["plans"]
        if item["id"] == payload.plan_id and (
            item.get("enabled", True)
            or current_user.get("is_test_account")
            or (current_user.get("is_demo") and current_user.get("demo_plan_id") == item["id"])
        )
    ), None)
    if plan is None:
        raise HTTPException(status_code=422, detail="Paket tidak tersedia.")
    owner_id = current_user["id"]
    affiliate_id = None
    is_affiliate = current_user.get("role") == "affiliate"
    demo_owner = current_user if current_user.get("is_demo") else None
    if current_user.get("role") == "dashboard_admin":
        raise HTTPException(status_code=403, detail="Admin dashboard hanya dapat melihat buku tamu undangan.")
    if is_affiliate:
        owner_id = current_user.get("owner_id")
        owner = await db.users.find_one({"id": owner_id}, {"_id": 0, "password_hash": 0}) if owner_id else None
        if owner is None or not await require_business_owner(owner):
            raise HTTPException(status_code=403, detail="Paket reseller pemilik akun tidak aktif.")
        if owner.get("is_demo"):
            demo_owner = owner
        if payload.plan_id not in {"basic", "premium"}:
            raise HTTPException(status_code=403, detail="Affiliate hanya dapat membuat undangan Basic atau Premium.")
        quota_field = f"{payload.plan_id}_quota"
        used_count = await db.invitations.count_documents({"affiliate_id": current_user["id"], "plan_id": payload.plan_id})
        if used_count >= current_user.get(quota_field, 0):
            raise HTTPException(status_code=409, detail=f"Kuota {plan['name']} affiliate sudah habis.")
        affiliate_id = current_user["id"]
    if demo_owner:
        if not is_affiliate and payload.plan_id != demo_owner.get("demo_plan_id"):
            raise HTTPException(status_code=403, detail="Akun demo hanya dapat membuat undangan sesuai paket demo yang dipilih.")
        if await db.invitations.count_documents({"owner_id": demo_owner["id"]}) >= 2:
            raise HTTPException(status_code=409, detail="Akun demo hanya dapat membuat maksimal 2 undangan.")

    has_test_access = current_user.get("is_test_account") is True

    if plan["id"] == "basic" and payload.slug:
        raise HTTPException(status_code=403, detail="Paket ini menggunakan link otomatis.")

    slug = slugify(payload.slug or f"{payload.title}-{uuid.uuid4().hex[:7]}")
    if len(slug) < 3:
        raise HTTPException(status_code=422, detail="Link undangan minimal 3 karakter.")
    await db.invitations.create_index("slug", unique=True)
    now = datetime.now(timezone.utc).isoformat()
    invitation = {
        "id": str(uuid.uuid4()),
        "owner_id": owner_id,
        "sales_owner_id": owner_id,
        "created_by": current_user["id"],
        "affiliate_id": affiliate_id,
        "plan_id": plan["id"],
        "title": payload.title.strip(),
        "slug": slug,
        "content": payload.content,
        "status": "active" if has_test_access or demo_owner else "draft",
        **({"package_entitlements": package_entitlements(plan)} if has_test_access or demo_owner else {}),
        "payment_id": None,
        "active_until": demo_owner.get("demo_until") if demo_owner else current_user.get("test_access_until") if has_test_access else None,
        "is_demo": bool(demo_owner),
        "created_at": now,
        "updated_at": now,
    }
    ensure_invitation_document_size(invitation)
    try:
        await db.invitations.insert_one(invitation)
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="Link tersebut sudah digunakan.") from None
    invitation.pop("_id", None)
    return invitation


@api_router.get("/invitations")
async def list_my_invitations(current_user=Depends(get_current_user)):
    if current_user.get("role") == "affiliate":
        return await db.invitations.find({"affiliate_id": current_user["id"]}, {"_id": 0}).to_list(length=200)
    if current_user.get("role") == "dashboard_admin":
        return await db.invitations.find(
            {"owner_id": current_user.get("owner_id"), "status": {"$in": ["active", "published"]}},
            {"_id": 0},
        ).to_list(length=200)
    return await db.invitations.find({"owner_id": current_user["id"]}, {"_id": 0}).to_list(length=200)


@api_router.get("/invitations/{invitation_id}")
async def get_my_invitation(invitation_id: str, current_user=Depends(get_current_user)):
    return await get_dashboard_invitation(invitation_id, current_user)


@api_router.patch("/invitations/{invitation_id}")
async def update_my_invitation(invitation_id: str, payload: InvitationUpdate, current_user=Depends(get_current_user)):
    if current_user.get("role") in {"dashboard_admin", "affiliate"}:
        raise HTTPException(status_code=403, detail="Perubahan undangan hanya dapat dilakukan pemilik paket.")
    invitation = await get_owned_invitation(invitation_id, current_user["id"])
    updates = payload.model_dump(exclude_unset=True)
    plan_config = await get_billing_config()
    plan = next(item for item in plan_config["plans"] if item["id"] == invitation["plan_id"])

    if "slug" in updates:
        if invitation["plan_id"] == "basic":
            raise HTTPException(status_code=403, detail="Perubahan link tidak tersedia pada paket ini.")
        updates["slug"] = slugify(updates["slug"] or "")
        if len(updates["slug"]) < 3:
            raise HTTPException(status_code=422, detail="Link undangan minimal 3 karakter.")

    updates = {key: value for key, value in updates.items() if value is not None}
    if updates:
        updates["draft_test_share_batch_id"] = None
        ensure_invitation_document_size({**invitation, **updates})
        updates["updated_at"] = datetime.now(timezone.utc).isoformat()
        try:
            await db.invitations.update_one({"id": invitation_id}, {"$set": updates})
        except DuplicateKeyError:
            raise HTTPException(status_code=409, detail="Link tersebut sudah digunakan.") from None
    return await get_owned_invitation(invitation_id, current_user["id"])


@api_router.delete("/invitations/{invitation_id}")
async def delete_my_draft_invitation(invitation_id: str, current_user=Depends(get_current_user)):
    await require_dashboard_owner(current_user)
    invitation = await get_owned_invitation(invitation_id, current_user["id"])
    if invitation.get("status") != "draft":
        raise HTTPException(status_code=409, detail="Hanya undangan draft yang dapat dihapus.")
    if invitation.get("payment_id") or invitation.get("pending_payment_id"):
        raise HTTPException(
            status_code=409,
            detail="Draft memiliki pembayaran yang sedang diproses atau sudah dibayar.",
        )

    pending_payment = await db.payment_orders.find_one({
        "owner_id": current_user["id"],
        "invitation_id": invitation_id,
        "status": "pending",
    }, {"_id": 0, "id": 1})
    if pending_payment:
        raise HTTPException(
            status_code=409,
            detail="Draft memiliki pembayaran yang sedang diproses atau sudah dibayar.",
        )

    result = await db.invitations.delete_one({
        "id": invitation_id,
        "owner_id": current_user["id"],
        "status": "draft",
    })
    if not result.deleted_count:
        raise HTTPException(status_code=409, detail="Draft berubah saat dihapus. Muat ulang lalu coba lagi.")
    return {"status": "deleted"}


@api_router.post("/invitations/{invitation_id}/draft-test-shares")
async def create_draft_test_shares(
    invitation_id: str,
    payload: DraftTestShareCreate,
    current_user=Depends(get_current_user),
):
    await require_dashboard_owner(current_user)
    invitation = await get_owned_invitation(invitation_id, current_user["id"])
    if invitation.get("status") != "draft":
        raise HTTPException(status_code=409, detail="Link tester hanya dapat dibuat untuk undangan berstatus draft.")

    shares_collection = db.invitation_test_shares
    await shares_collection.create_index("token_hash", unique=True)
    await shares_collection.create_index("expires_at", expireAfterSeconds=0)

    now = datetime.now(timezone.utc)
    expires_at = now + DRAFT_TEST_SHARE_TTL
    batch_id = str(uuid.uuid4())
    source_updated_at = invitation.get("updated_at")
    testers = []
    for recipient in payload.recipients:
        token = secrets.token_urlsafe(32)
        share = {
            "token_hash": hashlib.sha256(token.encode("utf-8")).hexdigest(),
            "invitation_id": invitation_id,
            "owner_id": current_user["id"],
            "batch_id": batch_id,
            "source_updated_at": source_updated_at,
            "recipient_name": recipient.name,
            "expires_at": expires_at,
        }
        await shares_collection.insert_one(share)
        testers.append({
            "token": token,
            "recipient_name": recipient.name,
            "expires_at": expires_at.isoformat(),
        })

    updated = await db.invitations.update_one(
        {
            "id": invitation_id,
            "owner_id": current_user["id"],
            "status": "draft",
            "updated_at": source_updated_at,
        },
        {"$set": {"draft_test_share_batch_id": batch_id}},
    )
    if not updated.matched_count:
        raise HTTPException(status_code=409, detail="Draft berubah saat link tester dibuat. Muat ulang lalu coba lagi.")
    return {"testers": testers}


@api_router.post("/invitations/{invitation_id}/publish")
async def publish_invitation(invitation_id: str, current_user=Depends(get_current_user)):
    if current_user.get("role") in {"dashboard_admin", "affiliate"}:
        raise HTTPException(status_code=403, detail="Publish undangan hanya dapat dilakukan pemilik paket.")
    invitation = await get_owned_invitation(invitation_id, current_user["id"])
    if invitation.get("status") not in {"active", "published"} or not invitation.get("active_until"):
        raise HTTPException(status_code=402, detail="Selesaikan pembayaran sebelum publish.")
    expires_at = datetime.fromisoformat(invitation["active_until"])
    if expires_at <= datetime.now(timezone.utc):
        await db.invitations.update_one({"id": invitation_id}, {"$set": {"status": "expired"}})
        raise HTTPException(status_code=402, detail="Masa aktif paket berakhir. Perpanjang paket untuk publish.")

    if invitation["status"] == "published":
        result = await db.invitations.update_one(
            {"id": invitation_id, "owner_id": current_user["id"], "status": "published"},
            {"$set": {"status": "active"}, "$unset": {"published_at": ""}},
        )
        if not result.matched_count:
            raise HTTPException(status_code=409, detail="Status undangan berubah. Muat ulang lalu coba lagi.")
        return {"status": "active", "active_until": invitation["active_until"]}

    result = await db.invitations.update_one(
        {"id": invitation_id, "owner_id": current_user["id"], "status": "active"},
        {"$set": {
            "status": "published",
            "published_at": datetime.now(timezone.utc).isoformat(),
            "draft_test_share_batch_id": None,
        }},
    )
    if not result.matched_count:
        raise HTTPException(status_code=409, detail="Status undangan berubah. Muat ulang lalu coba lagi.")
    return {"status": "published", "url": f"/i/{invitation['slug']}", "active_until": invitation["active_until"]}


def public_digital_envelope(content):
    envelope = content.get("digital_envelope")
    if not isinstance(envelope, dict):
        return {}

    public_envelope = {}
    bank = envelope.get("bank")
    if isinstance(bank, dict) and bank.get("enabled"):
        name = str(bank.get("name") or "").strip()
        account_name = str(bank.get("account_name") or "").strip()
        account_number = str(bank.get("account_number") or "").strip()
        if name and account_name and account_number:
            public_envelope["bank"] = {
                "enabled": True,
                "name": name,
                "account_name": account_name,
                "account_number": account_number,
            }

    e_wallet = envelope.get("e_wallet")
    if isinstance(e_wallet, dict) and e_wallet.get("enabled"):
        provider = str(e_wallet.get("provider") or "").strip()
        account_name = str(e_wallet.get("account_name") or "").strip()
        account_number = str(e_wallet.get("account_number") or "").strip()
        if provider and account_name and account_number:
            public_envelope["e_wallet"] = {
                "enabled": True,
                "provider": provider,
                "account_name": account_name,
                "account_number": account_number,
            }

    qris = envelope.get("qris")
    if isinstance(qris, dict) and qris.get("enabled"):
        image_url = str(qris.get("image_url") or "").strip()
        if image_url:
            public_envelope["qris"] = {
                "enabled": True,
                "image_url": image_url,
                "instructions": str(qris.get("instructions") or "").strip(),
            }
    return public_envelope


@api_router.get("/public/invitation-test-shares/{token}")
async def get_public_draft_test_share(token: str):
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    share = await db.invitation_test_shares.find_one({"token_hash": token_hash}, {"_id": 0})
    if share is None:
        raise HTTPException(status_code=404, detail="Link tester tidak ditemukan.")

    expires_at = share["expires_at"]
    if isinstance(expires_at, str):
        expires_at = datetime.fromisoformat(expires_at)
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= datetime.now(timezone.utc):
        raise HTTPException(status_code=410, detail="Masa berlaku link tester sudah berakhir.")

    invitation = await db.invitations.find_one(
        {"id": share["invitation_id"], "owner_id": share["owner_id"]},
        {"_id": 0},
    )
    if (
        invitation is None
        or invitation.get("status") != "draft"
        or invitation.get("draft_test_share_batch_id") != share["batch_id"]
        or invitation.get("updated_at") != share.get("source_updated_at")
    ):
        raise HTTPException(status_code=410, detail="Draft sudah berubah atau tidak lagi tersedia untuk diuji.")

    content = dict(invitation["content"])
    public_envelope = public_digital_envelope(content)
    if public_envelope:
        content["digital_envelope"] = public_envelope
    else:
        content.pop("digital_envelope", None)
    return {
        "title": invitation["title"],
        "slug": invitation["slug"],
        "content": content,
        "preview_recipient_name": share["recipient_name"],
        "expires_at": expires_at.isoformat(),
    }


@api_router.get("/public/invitations/{slug}")
async def get_public_invitation(slug: str):
    invitation = await db.invitations.find_one({"slug": slug, "status": "published"}, {"_id": 0})
    if invitation is None:
        raise HTTPException(status_code=404, detail="Undangan tidak tersedia.")
    if datetime.fromisoformat(invitation["active_until"]) <= datetime.now(timezone.utc):
        await db.invitations.update_one({"id": invitation["id"]}, {"$set": {"status": "expired"}})
        raise HTTPException(status_code=410, detail="Masa aktif undangan sudah berakhir.")
    content = dict(invitation["content"])
    public_envelope = public_digital_envelope(content)
    if public_envelope:
        content["digital_envelope"] = public_envelope
    else:
        content.pop("digital_envelope", None)
    return {"title": invitation["title"], "slug": invitation["slug"], "content": content}


async def get_published_invitation(slug: str):
    invitation = await db.invitations.find_one({"slug": slug, "status": "published"}, {"_id": 0})
    if invitation is None:
        raise HTTPException(status_code=404, detail="Undangan tidak tersedia.")
    if datetime.fromisoformat(invitation["active_until"]) <= datetime.now(timezone.utc):
        raise HTTPException(status_code=410, detail="Masa aktif undangan sudah berakhir.")
    return invitation


def public_guestbook_entry(entry):
    return {
        "id": entry["id"],
        "name": entry["name"],
        "message": entry["message"],
        "attendance": entry["attendance"],
        "guests": entry["guests"],
        "created_at": entry["created_at"],
    }


@api_router.get("/public/invitations/{slug}/guestbook")
async def list_public_guestbook(slug: str):
    invitation = await get_published_invitation(slug)
    entries = await db.guestbook_entries.find(
        {"invitation_id": invitation["id"], "status": "visible"},
        {"_id": 0},
    ).sort("created_at", -1).to_list(length=200)
    return [public_guestbook_entry(entry) for entry in entries]


@api_router.post("/public/invitations/{slug}/guestbook")
async def create_public_guestbook(slug: str, payload: GuestbookEntryCreate):
    invitation = await get_published_invitation(slug)
    entry = {
        "id": str(uuid.uuid4()),
        "invitation_id": invitation["id"],
        "owner_id": invitation["owner_id"],
        **payload.model_dump(),
        "status": "visible",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.guestbook_entries.insert_one(entry)
    return public_guestbook_entry(entry)


def public_testimonial_entry(entry):
    return {
        "id": entry["id"],
        "kind": entry.get("kind", "testimonial"),
        "name": entry["name"],
        "event": entry["event"],
        "message": entry["message"],
        "rating": entry["rating"],
        "image": entry.get("image") or "",
        "video": entry.get("video") or "",
        "created_at": entry["created_at"],
    }


def valid_testimonial_media_signature(media_type: str, content_type: str, header: bytes) -> bool:
    if media_type == "image":
        return (
            (content_type == "image/jpeg" and header.startswith(b"\xff\xd8\xff"))
            or (content_type == "image/png" and header.startswith(b"\x89PNG\r\n\x1a\n"))
            or (content_type == "image/webp" and header.startswith(b"RIFF") and header[8:12] == b"WEBP")
            or (content_type == "image/gif" and header[:6] in {b"GIF87a", b"GIF89a"})
        )
    return (
        (content_type == "video/mp4" and len(header) >= 8 and header[4:8] == b"ftyp")
        or (content_type == "video/webm" and header.startswith(b"\x1a\x45\xdf\xa3"))
        or (content_type == "video/ogg" and header.startswith(b"OggS"))
    )


@api_router.get("/public/nunuy-testimonials")
async def get_public_nunuy_testimonials():
    document = await db.nunuy_testimonial_content.find_one(
        {"site": "nunuy"},
        {"_id": 0, "testimonials": 1},
    )
    return {"testimonials": document.get("testimonials") if document else None}


@api_router.put("/admin/nunuy-testimonials")
async def update_nunuy_testimonials(
    payload: NunuyTestimonialsUpdate,
    _admin=Depends(require_authenticated_admin),
):
    if _admin["scope"] not in {"all", "nunuy"}:
        raise HTTPException(status_code=403, detail="Akun admin tidak memiliki akses ke website Nunuy.")

    testimonials = payload.testimonials
    for item in testimonials.items:
        if item.image.startswith("data:") or item.video.startswith("data:"):
            raise HTTPException(
                status_code=422,
                detail="Unggah foto dan video melalui tombol media agar file tersimpan di server.",
            )

    saved_testimonials = testimonials.model_dump()
    await db.nunuy_testimonial_content.update_one(
        {"site": "nunuy"},
        {
            "$set": {
                "site": "nunuy",
                "testimonials": saved_testimonials,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
        },
        upsert=True,
    )
    return {"testimonials": saved_testimonials}


@api_router.post("/admin/testimonial-media/{site}", status_code=201)
async def upload_testimonial_media(
    site: Literal["nunuy"],
    request: Request,
    media_type: Literal["image", "video"],
    _admin=Depends(require_authenticated_admin),
):
    if _admin["scope"] not in {"all", site}:
        raise HTTPException(status_code=403, detail="Akun admin tidak memiliki akses ke website Nunuy.")

    return await save_testimonial_media(request, media_type)


@api_router.post("/public/testimonial-media", status_code=201)
async def upload_public_testimonial_media(
    request: Request,
    media_type: Literal["image", "video"],
):
    return await save_testimonial_media(request, media_type)


async def save_testimonial_media(request: Request, media_type: Literal["image", "video"]):
    content_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    extension = TESTIMONIAL_MEDIA_TYPES[media_type].get(content_type)
    if not extension:
        raise HTTPException(status_code=415, detail="Format media tidak didukung.")

    content_length = request.headers.get("content-length")
    if content_length:
        try:
            declared_size = int(content_length)
        except ValueError:
            raise HTTPException(status_code=400, detail="Ukuran unggahan tidak valid.") from None
        if declared_size > TESTIMONIAL_MEDIA_MAX_BYTES[media_type]:
            raise HTTPException(status_code=413, detail="File media melebihi batas ukuran yang diizinkan.")

    TESTIMONIAL_MEDIA_DIRECTORY.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid.uuid4().hex}{extension}"
    media_path = TESTIMONIAL_MEDIA_DIRECTORY / filename
    temporary_path = TESTIMONIAL_MEDIA_DIRECTORY / f".{filename}.upload"
    uploaded_size = 0
    signature = bytearray()
    try:
        with temporary_path.open("xb") as destination:
            async for chunk in request.stream():
                if not chunk:
                    continue
                uploaded_size += len(chunk)
                if uploaded_size > TESTIMONIAL_MEDIA_MAX_BYTES[media_type]:
                    raise HTTPException(status_code=413, detail="File media melebihi batas ukuran yang diizinkan.")
                if len(signature) < 32:
                    signature.extend(chunk[:32 - len(signature)])
                destination.write(chunk)

        if not valid_testimonial_media_signature(media_type, content_type, bytes(signature)):
            raise HTTPException(status_code=415, detail="Isi file tidak sesuai dengan format media yang dipilih.")
        temporary_path.replace(media_path)
    finally:
        temporary_path.unlink(missing_ok=True)

    return {
        "path": f"/media/testimonials/{filename}",
        "mediaType": media_type,
        "size": uploaded_size,
    }


@api_router.get("/media/testimonials/{filename}", name="get_testimonial_media")
async def get_testimonial_media(filename: str):
    if not re.fullmatch(r"[a-f0-9]{32}\.(?:jpg|png|webp|gif|mp4|webm|ogv)", filename):
        raise HTTPException(status_code=404, detail="Media tidak ditemukan.")
    media_path = TESTIMONIAL_MEDIA_DIRECTORY / filename
    if not media_path.is_file():
        raise HTTPException(status_code=404, detail="Media tidak ditemukan.")
    media_type = next(
        content_type
        for content_type, extension in {
            **TESTIMONIAL_MEDIA_TYPES["image"],
            **TESTIMONIAL_MEDIA_TYPES["video"],
        }.items()
        if media_path.suffix == extension
    )
    return FileResponse(
        media_path,
        media_type=media_type,
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
        },
    )


@api_router.get("/public/testimonials/{site}")
async def list_public_testimonials(site: Literal["portal", "gibrig", "nunuy", "invitation"]):
    entries = await db.testimonials.find(
        {"site": site, "status": "visible"},
        {"_id": 0},
    ).sort("created_at", -1).to_list(length=100)
    return [public_testimonial_entry(entry) for entry in entries]


@api_router.post("/public/testimonials")
async def create_public_testimonial(payload: PublicTestimonialCreate):
    entry = {
        "id": str(uuid.uuid4()),
        **payload.model_dump(),
        "status": "visible" if payload.site == "nunuy" and payload.kind == "testimonial" else "pending",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.testimonials.insert_one(entry)
    return {"id": entry["id"], "status": entry["status"], "created_at": entry["created_at"]}


@api_router.get("/admin/testimonials")
async def list_admin_testimonials(
    site: Literal["portal", "gibrig", "nunuy", "invitation"] | None = None,
    _admin=Depends(require_authenticated_admin),
):
    if _admin["scope"] != "all" and site != _admin["scope"]:
        raise HTTPException(status_code=403, detail="Akun admin tidak memiliki akses ke testimoni website ini.")
    query = {"status": {"$in": ["pending", "visible"]}}
    if site:
        query["site"] = site
    entries = await db.testimonials.find(query, {"_id": 0}).sort("created_at", -1).to_list(length=500)
    return entries


@api_router.patch("/admin/testimonials/{testimonial_id}")
async def moderate_testimonial(
    testimonial_id: str,
    payload: TestimonialModeration,
    _admin=Depends(require_authenticated_admin),
):
    entry = await db.testimonials.find_one({"id": testimonial_id}, {"_id": 0, "site": 1})
    if entry is None:
        raise HTTPException(status_code=404, detail="Testimoni tidak ditemukan.")
    if _admin["scope"] != "all" and entry.get("site") != _admin["scope"]:
        raise HTTPException(status_code=403, detail="Akun admin tidak memiliki akses ke testimoni website ini.")
    result = await db.testimonials.update_one(
        {"id": testimonial_id},
        {"$set": {"status": payload.status}},
    )
    if result.modified_count == 0:
        entry = await db.testimonials.find_one({"id": testimonial_id}, {"_id": 0, "status": 1})
        if entry is None:
            raise HTTPException(status_code=404, detail="Testimoni tidak ditemukan.")
        if entry.get("status") != payload.status:
            raise HTTPException(status_code=409, detail="Status testimoni tidak dapat diperbarui.")
    return {"id": testimonial_id, "status": payload.status}


@api_router.delete("/admin/testimonials/{testimonial_id}")
async def delete_testimonial(
    testimonial_id: str,
    _admin=Depends(require_authenticated_admin),
):
    entry = await db.testimonials.find_one({"id": testimonial_id}, {"_id": 0, "site": 1})
    if entry is None:
        raise HTTPException(status_code=404, detail="Testimoni tidak ditemukan.")
    if _admin["scope"] != "all" and entry.get("site") != _admin["scope"]:
        raise HTTPException(status_code=403, detail="Akun admin tidak memiliki akses ke testimoni ini.")
    result = await db.testimonials.delete_one({"id": testimonial_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Testimoni tidak ditemukan.")
    return {"id": testimonial_id, "deleted": True}


@api_router.post("/public/nunuy-consultations")
async def create_public_nunuy_consultation(payload: PublicNunuyConsultationCreate):
    consultation_id = str(uuid.uuid4())
    entry = {
        "id": consultation_id,
        **payload.model_dump(mode="json"),
        "status": "new",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.nunuy_consultations.insert_one(entry)
    return {"id": consultation_id, "status": entry["status"]}


@api_router.get("/admin/nunuy-consultations")
async def list_nunuy_consultations(_admin=Depends(require_nunuy_admin)):
    entries = await db.nunuy_consultations.find({}, {"_id": 0}).sort("created_at", -1).to_list(length=500)
    return entries


@api_router.patch("/admin/nunuy-consultations/{consultation_id}")
async def update_nunuy_consultation_status(
    consultation_id: str,
    payload: NunuyConsultationStatusUpdate,
    _admin=Depends(require_nunuy_admin),
):
    result = await db.nunuy_consultations.update_one(
        {"id": consultation_id},
        {"$set": {"status": payload.status, "updated_at": datetime.now(timezone.utc).isoformat()}},
    )
    if result.modified_count == 0:
        entry = await db.nunuy_consultations.find_one({"id": consultation_id}, {"_id": 0, "status": 1})
        if entry is None:
            raise HTTPException(status_code=404, detail="Konsultasi tidak ditemukan.")
        if entry.get("status") != payload.status:
            raise HTTPException(status_code=409, detail="Status konsultasi tidak dapat diperbarui.")
    return {"id": consultation_id, "status": payload.status}


def public_invitation_ticket(ticket, invitation):
    content = invitation.get("content", {})
    return {
        "name": ticket["name"],
        "invitation_title": invitation["title"],
        "slug": invitation["slug"],
        "event_date": content.get("event_date"),
        "event_time": content.get("event_time"),
        "venue": content.get("venue"),
        "checked_in_at": ticket.get("checked_in_at"),
    }


@api_router.get("/public/invitation-tickets/{ticket_token}")
async def get_public_invitation_ticket(ticket_token: str):
    ticket = await db.invitation_tickets.find_one({"token": ticket_token}, {"_id": 0})
    if ticket is None:
        raise HTTPException(status_code=404, detail="Tiket undangan tidak ditemukan.")
    invitation = await db.invitations.find_one(
        {"id": ticket["invitation_id"]},
        {"_id": 0, "id": 1, "title": 1, "slug": 1, "content": 1},
    )
    if invitation is None:
        raise HTTPException(status_code=404, detail="Undangan untuk tiket ini tidak ditemukan.")
    return public_invitation_ticket(ticket, invitation)


@api_router.post("/invitations/{invitation_id}/tickets")
async def create_invitation_tickets(
    invitation_id: str,
    payload: InvitationTicketBatch,
    current_user=Depends(get_current_user),
):
    if current_user.get("role") == "dashboard_admin":
        raise HTTPException(status_code=403, detail="Admin tambahan tidak dapat membuat atau mengelola tiket.")
    invitation = await get_dashboard_invitation(invitation_id, current_user)
    if invitation.get("status") != "published" or datetime.fromisoformat(invitation["active_until"]) <= datetime.now(timezone.utc):
        raise HTTPException(status_code=409, detail="Publish undangan yang masih aktif sebelum membuat tiket barcode.")
    entitlements = invitation_entitlements(invitation)
    bulk_upload_enabled = invitation.get("plan_id") in {"premium", "business"} and entitlements["bulk_upload_enabled"]
    if payload.bulk_upload and not bulk_upload_enabled:
        raise HTTPException(status_code=403, detail="Paket aktif tidak memiliki limit bulk upload. Aktifkan paket dengan fitur bulk upload terlebih dahulu.")
    if not bulk_upload_enabled and len(payload.recipients) > 1:
        raise HTTPException(status_code=403, detail="Paket ini tidak mengaktifkan upload massal; buat satu tiket penerima per permintaan.")
    if len(payload.recipients) > entitlements["max_recipients"]:
        raise HTTPException(
            status_code=409,
            detail=f"Paket ini membatasi maksimal {entitlements['max_recipients']} penerima per permintaan.",
        )

    tickets_collection = db.invitation_tickets
    await tickets_collection.create_index([("token", 1)], unique=True)
    await tickets_collection.create_index(
        [("invitation_id", 1), ("phone", 1), ("name", 1)],
        unique=True,
    )
    tickets = []
    for recipient in payload.recipients:
        identity = {
            "invitation_id": invitation_id,
            "phone": recipient.phone,
            "name": recipient.name.strip(),
        }
        ticket = await tickets_collection.find_one(identity, {"_id": 0})
        if ticket is None:
            now = datetime.now(timezone.utc).isoformat()
            ticket = {
                "id": str(uuid.uuid4()),
                **identity,
                "owner_id": invitation["owner_id"],
                "token": secrets.token_urlsafe(32),
                "category": recipient.category or "Umum",
                "bulk_upload": payload.bulk_upload,
                "delivery_status": "pending",
                "whatsapp_consent": recipient.whatsapp_consent,
                "created_at": now,
                **({
                    "whatsapp_consent_recorded_at": now,
                    "whatsapp_consent_recorded_by": current_user["id"],
                } if recipient.whatsapp_consent else {}),
            }
            try:
                await tickets_collection.insert_one(ticket)
            except DuplicateKeyError:
                ticket = await tickets_collection.find_one(identity, {"_id": 0})
                if ticket is None:
                    raise
        else:
            ticket_updates = {}
            if recipient.category:
                ticket_updates["category"] = recipient.category
            if payload.bulk_upload:
                ticket_updates["bulk_upload"] = True
            if recipient.whatsapp_consent and not ticket.get("whatsapp_consent"):
                ticket_updates.update({
                    "whatsapp_consent": True,
                    "whatsapp_consent_recorded_at": datetime.now(timezone.utc).isoformat(),
                    "whatsapp_consent_recorded_by": current_user["id"],
                })
            if ticket_updates:
                await tickets_collection.update_one(identity, {"$set": ticket_updates})
                ticket.update(ticket_updates)
        tickets.append({
            "id": ticket["id"],
            "name": ticket["name"],
            "phone": ticket["phone"],
            "category": ticket.get("category", "Umum"),
            "whatsapp_consent": ticket.get("whatsapp_consent", False),
            "token": ticket["token"],
            "delivery_status": ticket.get("delivery_status", "pending"),
            "checked_in_at": ticket.get("checked_in_at"),
            "check_in_method": ticket.get("check_in_method"),
            "created_at": ticket.get("created_at"),
        })
    return {"tickets": tickets}


@api_router.get("/invitations/{invitation_id}/tickets")
async def list_invitation_tickets(invitation_id: str, current_user=Depends(get_current_user)):
    await get_dashboard_invitation(invitation_id, current_user)
    tickets = await db.invitation_tickets.find(
        {"invitation_id": invitation_id},
        {"_id": 0, "id": 1, "name": 1, "phone": 1, "token": 1, "category": 1, "whatsapp_consent": 1, "delivery_status": 1, "delivery_error": 1, "sent_at": 1, "checked_in_at": 1, "created_at": 1},
    ).sort("created_at", -1).to_list(length=5000)
    return {"tickets": [{
        "id": ticket["id"],
        "name": ticket["name"],
        "phone": ticket["phone"],
        "token": ticket["token"],
        "category": ticket.get("category", "Umum"),
        "whatsapp_consent": ticket.get("whatsapp_consent", False),
        "delivery_status": ticket.get("delivery_status", "pending"),
        "delivery_error": ticket.get("delivery_error"),
        "sent_at": ticket.get("sent_at"),
        "checked_in_at": ticket.get("checked_in_at"),
        "check_in_method": ticket.get("check_in_method"),
        "created_at": ticket.get("created_at"),
    } for ticket in tickets]}


@api_router.patch("/invitations/{invitation_id}/tickets/{ticket_id}")
async def update_invitation_ticket_delivery(
    invitation_id: str,
    ticket_id: str,
    payload: InvitationTicketDeliveryUpdate,
    current_user=Depends(get_current_user),
):
    if current_user.get("role") != "user":
        raise HTTPException(status_code=403, detail="Hanya pemilik undangan yang dapat memperbarui status pengiriman.")
    await get_dashboard_invitation(invitation_id, current_user)
    ticket = await db.invitation_tickets.find_one(
        {"id": ticket_id, "invitation_id": invitation_id},
        {"_id": 0, "id": 1},
    )
    if ticket is None:
        raise HTTPException(status_code=404, detail="Tiket undangan tidak ditemukan.")
    now = datetime.now(timezone.utc).isoformat()
    updates = {
        "delivery_status": payload.status,
        "delivery_updated_at": now,
    }
    if payload.status == "sent":
        updates["sent_at"] = now
    elif payload.status == "failed":
        updates["delivery_error"] = "Status ditandai gagal oleh pemilik undangan."
    else:
        updates["delivery_error"] = None
    await db.invitation_tickets.update_one(
        {"id": ticket_id, "invitation_id": invitation_id},
        {"$set": updates},
    )
    return {"id": ticket_id, "delivery_status": payload.status}


def meta_whatsapp_configuration():
    access_token = os.environ.get("META_WHATSAPP_ACCESS_TOKEN", "").strip()
    phone_number_id = os.environ.get("META_WHATSAPP_PHONE_NUMBER_ID", "").strip()
    api_version = os.environ.get("META_WHATSAPP_API_VERSION", "v23.0").strip()
    template_name = os.environ.get("META_WHATSAPP_TEMPLATE_NAME", "").strip()
    template_language = os.environ.get("META_WHATSAPP_TEMPLATE_LANGUAGE", "id").strip()
    public_app_url = os.environ.get("PUBLIC_APP_URL", "").strip().rstrip("/")
    parsed_public_url = urlparse(public_app_url)
    ready = bool(
        access_token
        and phone_number_id
        and re.fullmatch(r"v[0-9]+\.[0-9]+", api_version)
        and template_name
        and template_language
        and parsed_public_url.scheme == "https"
        and parsed_public_url.netloc
    )
    return {
        "ready": ready,
        "template_name": template_name or None,
        "template_language": template_language or None,
    }


async def send_meta_whatsapp_template(invitation, ticket):
    config = meta_whatsapp_configuration()
    if not config["ready"]:
        raise HTTPException(
            status_code=503,
            detail="Meta WhatsApp Cloud API belum dikonfigurasi lengkap. Periksa token, phone number ID, template, dan URL publik HTTPS.",
        )
    access_token = os.environ["META_WHATSAPP_ACCESS_TOKEN"].strip()
    phone_number_id = os.environ["META_WHATSAPP_PHONE_NUMBER_ID"].strip()
    api_version = os.environ.get("META_WHATSAPP_API_VERSION", "v23.0").strip()
    public_app_url = os.environ["PUBLIC_APP_URL"].strip().rstrip("/")
    invitation_url = (
        f"{public_app_url}/undangan/{quote(invitation['slug'], safe='')}"
        f"?to={quote(ticket['name'], safe='')}&ticket={quote(ticket['token'], safe='')}"
    )
    request_payload = {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": ticket["phone"],
        "type": "template",
        "template": {
            "name": config["template_name"],
            "language": {"code": config["template_language"]},
            "components": [{
                "type": "body",
                "parameters": [
                    {"type": "text", "text": ticket["name"]},
                    {"type": "text", "text": invitation["title"]},
                    {"type": "text", "text": invitation_url},
                ],
            }],
        },
        "biz_opaque_callback_data": f"nuansa-ticket:{ticket['id']}",
    }
    request_url = f"https://graph.facebook.com/{api_version}/{phone_number_id}/messages"
    try:
        async with httpx.AsyncClient(timeout=20) as client_http:
            response = await client_http.post(
                request_url,
                headers={"Authorization": f"Bearer {access_token}"},
                json=request_payload,
            )
            response.raise_for_status()
            return response.json()
    except httpx.HTTPStatusError as error:
        logging.getLogger(__name__).warning(
            "Meta WhatsApp Cloud API menolak pengiriman (HTTP %s).",
            error.response.status_code,
        )
        raise HTTPException(status_code=502, detail="Meta WhatsApp Cloud API menolak pengiriman pesan.") from error
    except httpx.RequestError as error:
        logging.getLogger(__name__).warning("Meta WhatsApp Cloud API tidak dapat dijangkau: %s", error)
        raise HTTPException(status_code=502, detail="Meta WhatsApp Cloud API tidak dapat dijangkau.") from error
    except ValueError as error:
        raise HTTPException(status_code=502, detail="Respons Meta WhatsApp Cloud API tidak valid.") from error


@api_router.get("/whatsapp/cloud-status")
async def get_whatsapp_cloud_status(_current_user=Depends(get_current_user)):
    return meta_whatsapp_configuration()


@api_router.post("/invitations/{invitation_id}/tickets/{ticket_id}/send-whatsapp")
async def send_invitation_ticket_whatsapp(
    invitation_id: str,
    ticket_id: str,
    current_user=Depends(get_current_user),
):
    if current_user.get("role") != "user":
        raise HTTPException(status_code=403, detail="Hanya pemilik undangan yang dapat mengirim undangan.")
    invitation = await get_dashboard_invitation(invitation_id, current_user)
    if invitation.get("status") != "published" or datetime.fromisoformat(invitation["active_until"]) <= datetime.now(timezone.utc):
        raise HTTPException(status_code=409, detail="Publish undangan yang masih aktif sebelum mengirim pesan.")
    entitlements = invitation_entitlements(invitation)
    if invitation.get("plan_id") not in {"premium", "business"} or not entitlements["bulk_upload_enabled"]:
        raise HTTPException(status_code=403, detail="Paket aktif tidak memiliki limit bulk upload. Aktifkan paket dengan fitur bulk upload terlebih dahulu.")
    if not meta_whatsapp_configuration()["ready"]:
        raise HTTPException(status_code=503, detail="Meta WhatsApp Cloud API belum dikonfigurasi untuk pengiriman.")

    ticket = await db.invitation_tickets.find_one(
        {"id": ticket_id, "invitation_id": invitation_id},
        {"_id": 0},
    )
    if ticket is None:
        raise HTTPException(status_code=404, detail="Tiket undangan tidak ditemukan.")
    if not ticket.get("bulk_upload"):
        raise HTTPException(status_code=403, detail="Tiket ini tidak dibuat dari bulk upload yang telah diaktifkan.")
    if not ticket.get("whatsapp_consent"):
        raise HTTPException(status_code=403, detail="Persetujuan penerima untuk menerima pesan WhatsApp belum tercatat.")
    previous_status = ticket.get("delivery_status", "pending")
    if previous_status not in {"pending", "failed"}:
        raise HTTPException(status_code=409, detail="Pesan sudah dikirim atau sedang diproses.")
    await db.invitation_tickets.create_index("whatsapp_message_id", unique=True, sparse=True)
    now = datetime.now(timezone.utc).isoformat()
    claim = await db.invitation_tickets.update_one(
        {
            "id": ticket_id,
            "invitation_id": invitation_id,
            "delivery_status": ticket.get("delivery_status"),
            "whatsapp_consent": True,
        },
        {
            "$set": {"delivery_status": "sending", "send_started_at": now},
            "$unset": {"delivery_error": ""},
        },
    )
    if claim.matched_count == 0:
        raise HTTPException(status_code=409, detail="Pengiriman penerima ini sedang diproses oleh permintaan lain.")

    try:
        result = await send_meta_whatsapp_template(invitation, ticket)
        messages = result.get("messages") if isinstance(result, dict) else None
        message_id = messages[0].get("id") if messages and isinstance(messages[0], dict) else None
        if not message_id:
            raise HTTPException(status_code=502, detail="Meta tidak mengembalikan ID pesan; status pengiriman tidak dapat diverifikasi.")
    except HTTPException:
        await db.invitation_tickets.update_one(
            {"id": ticket_id, "delivery_status": "sending"},
            {"$set": {
                "delivery_status": "failed",
                "delivery_error": "Meta Cloud API gagal menerima pesan.",
                "delivery_updated_at": datetime.now(timezone.utc).isoformat(),
            }},
        )
        raise

    sent_at = datetime.now(timezone.utc).isoformat()
    await db.invitation_tickets.update_one(
        {"id": ticket_id, "delivery_status": "sending"},
        {"$set": {
            "delivery_status": "sent",
            "whatsapp_message_id": message_id,
            "sent_at": sent_at,
            "delivery_updated_at": sent_at,
        }, "$unset": {"delivery_error": ""}},
    )
    return {"id": ticket_id, "delivery_status": "sent", "whatsapp_message_id": message_id}


@api_router.get("/whatsapp/webhook")
async def verify_whatsapp_webhook(request: Request):
    verify_token = os.environ.get("META_WHATSAPP_WEBHOOK_VERIFY_TOKEN", "").strip()
    if not verify_token:
        raise HTTPException(status_code=503, detail="Webhook WhatsApp belum dikonfigurasi.")
    query = request.query_params
    if query.get("hub.mode") != "subscribe" or not hmac.compare_digest(query.get("hub.verify_token", ""), verify_token):
        raise HTTPException(status_code=403, detail="Verifikasi webhook WhatsApp gagal.")
    return Response(content=query.get("hub.challenge", ""), media_type="text/plain")


@api_router.post("/whatsapp/webhook")
async def receive_whatsapp_webhook(request: Request):
    app_secret = os.environ.get("META_WHATSAPP_APP_SECRET", "").strip()
    if not app_secret:
        raise HTTPException(status_code=503, detail="Secret webhook WhatsApp belum dikonfigurasi.")
    body = await request.body()
    expected_signature = "sha256=" + hmac.new(app_secret.encode(), body, hashlib.sha256).hexdigest()
    received_signature = request.headers.get("x-hub-signature-256", "")
    if not hmac.compare_digest(received_signature, expected_signature):
        raise HTTPException(status_code=403, detail="Tanda tangan webhook WhatsApp tidak valid.")
    try:
        payload = json.loads(body)
    except json.JSONDecodeError as error:
        raise HTTPException(status_code=400, detail="Payload webhook WhatsApp tidak valid.") from error

    for entry in payload.get("entry", []):
        for change in entry.get("changes", []):
            value = change.get("value", {})
            for status_item in value.get("statuses", []):
                message_id = status_item.get("id")
                provider_status = str(status_item.get("status", "")).lower()
                if not message_id or provider_status not in {"sent", "delivered", "read", "failed"}:
                    continue
                ticket = await db.invitation_tickets.find_one(
                    {"whatsapp_message_id": message_id},
                    {"_id": 0, "id": 1, "delivery_status": 1},
                )
                if ticket is None:
                    continue
                current_status = ticket.get("delivery_status", "pending")
                if current_status in {"read", "failed"} and provider_status != current_status:
                    continue
                status_order = {"pending": 0, "sending": 0, "sent": 1, "delivered": 2, "read": 3}
                if provider_status != "failed" and status_order.get(current_status, 0) > status_order[provider_status]:
                    continue
                if provider_status == "failed" and current_status in {"delivered", "read"}:
                    continue
                update = {
                    "delivery_status": provider_status,
                    "delivery_updated_at": datetime.now(timezone.utc).isoformat(),
                }
                errors = status_item.get("errors", [])
                if provider_status == "failed":
                    first_error = errors[0] if errors else {}
                    error_message = (
                        first_error.get("title") or first_error.get("message")
                        if isinstance(first_error, dict)
                        else None
                    )
                    update["delivery_error"] = str(error_message or "Pesan gagal dikirim.")[:300]
                    mongo_update = {"$set": update}
                else:
                    mongo_update = {"$set": update, "$unset": {"delivery_error": ""}}
                await db.invitation_tickets.update_one(
                    {"id": ticket["id"], "delivery_status": current_status},
                    mongo_update,
                )
    return {"status": "ok"}


async def ensure_ticket_guestbook_entry(ticket, invitation_id: str, owner_id: str):
    entry = await db.guestbook_entries.find_one({"ticket_id": ticket["id"]}, {"_id": 0})
    if entry is not None:
        return entry
    checked_in_at = ticket["checked_in_at"]
    check_in_method = ticket.get("check_in_method", "qr")
    source = "manual_check_in" if check_in_method == "manual" else "barcode_check_in"
    entry = {
        "id": ticket["id"],
        "ticket_id": ticket["id"],
        "invitation_id": invitation_id,
        "owner_id": owner_id,
        "name": ticket["name"],
        "message": "Check-in kehadiran secara manual." if check_in_method == "manual" else "Check-in kehadiran melalui barcode undangan.",
        "attendance": "attending",
        "guests": 1,
        "status": "hidden",
        "source": source,
        "created_at": checked_in_at,
        "checked_in_at": checked_in_at,
    }
    try:
        await db.guestbook_entries.insert_one(entry)
    except DuplicateKeyError:
        entry = await db.guestbook_entries.find_one({"ticket_id": ticket["id"]}, {"_id": 0})
    return entry


async def record_invitation_ticket_check_in(invitation, ticket, check_in_method: str):
    if ticket.get("checked_in_at"):
        entry = await ensure_ticket_guestbook_entry(ticket, invitation["id"], invitation["owner_id"])
        return {"already_checked_in": True, "entry": entry}

    checked_in_at = datetime.now(timezone.utc).isoformat()
    result = await db.invitation_tickets.update_one(
        {"id": ticket["id"], "checked_in_at": {"$exists": False}},
        {"$set": {"checked_in_at": checked_in_at, "check_in_method": check_in_method}},
    )
    if not result.modified_count:
        ticket = await db.invitation_tickets.find_one({"id": ticket["id"]}, {"_id": 0})
        if ticket is None:
            raise HTTPException(status_code=404, detail="Tiket undangan tidak ditemukan.")
        entry = await ensure_ticket_guestbook_entry(ticket, invitation["id"], invitation["owner_id"])
        return {"already_checked_in": True, "entry": entry}

    ticket["checked_in_at"] = checked_in_at
    ticket["check_in_method"] = check_in_method
    entry = await ensure_ticket_guestbook_entry(ticket, invitation["id"], invitation["owner_id"])
    return {"already_checked_in": False, "entry": entry}


@api_router.post("/invitations/{invitation_id}/check-in")
async def check_in_invitation_ticket(
    invitation_id: str,
    payload: InvitationTicketCheckIn,
    current_user=Depends(get_current_user),
):
    invitation = await get_dashboard_invitation(invitation_id, current_user)
    ticket = await db.invitation_tickets.find_one(
        {"invitation_id": invitation_id, "token": payload.ticket_token},
        {"_id": 0},
    )
    if ticket is None:
        raise HTTPException(status_code=404, detail="Barcode tidak cocok dengan undangan ini.")

    await db.guestbook_entries.create_index([("ticket_id", 1)], unique=True, sparse=True)
    return await record_invitation_ticket_check_in(invitation, ticket, "qr")


@api_router.post("/invitations/{invitation_id}/tickets/{ticket_id}/check-in")
async def manually_check_in_invitation_ticket(
    invitation_id: str,
    ticket_id: str,
    current_user=Depends(get_current_user),
):
    if current_user.get("role") not in {"user", "dashboard_admin"}:
        raise HTTPException(status_code=403, detail="Check-in manual hanya tersedia bagi pemilik acara dan admin buku tamu.")
    invitation = await get_dashboard_invitation(invitation_id, current_user)
    ticket = await db.invitation_tickets.find_one(
        {"id": ticket_id, "invitation_id": invitation_id},
        {"_id": 0},
    )
    if ticket is None:
        raise HTTPException(status_code=404, detail="Tamu tidak ditemukan pada undangan ini.")

    await db.guestbook_entries.create_index([("ticket_id", 1)], unique=True, sparse=True)
    return await record_invitation_ticket_check_in(invitation, ticket, "manual")


@api_router.get("/invitations/{invitation_id}/guestbook")
async def list_my_guestbook(invitation_id: str, current_user=Depends(get_current_user)):
    await get_dashboard_invitation(invitation_id, current_user)
    return await db.guestbook_entries.find(
        {"invitation_id": invitation_id},
        {"_id": 0},
    ).sort("created_at", -1).to_list(length=500)


@api_router.patch("/invitations/{invitation_id}/guestbook/{entry_id}")
async def moderate_guestbook(invitation_id: str, entry_id: str, payload: GuestbookModeration, current_user=Depends(get_current_user)):
    if current_user.get("role") in {"dashboard_admin", "affiliate"}:
        raise HTTPException(status_code=403, detail="Admin tambahan hanya dapat melihat buku tamu.")
    await get_owned_invitation(invitation_id, current_user["id"])
    result = await db.guestbook_entries.update_one(
        {"id": entry_id, "invitation_id": invitation_id},
        {"$set": {"status": payload.status}},
    )
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Kiriman tamu tidak ditemukan.")
    return {"status": payload.status}


@api_router.delete("/invitations/{invitation_id}/guestbook/{entry_id}")
async def delete_guestbook(invitation_id: str, entry_id: str, current_user=Depends(get_current_user)):
    if current_user.get("role") in {"dashboard_admin", "affiliate"}:
        raise HTTPException(status_code=403, detail="Admin tambahan hanya dapat melihat buku tamu.")
    await get_owned_invitation(invitation_id, current_user["id"])
    result = await db.guestbook_entries.delete_one({"id": entry_id, "invitation_id": invitation_id})
    if not result.deleted_count:
        raise HTTPException(status_code=404, detail="Kiriman tamu tidak ditemukan.")
    return {"status": "deleted"}


@api_router.post("/invitations/{invitation_id}/payments")
async def create_invitation_payment(invitation_id: str, payload: PaymentCreate, current_user=Depends(get_current_user)):
    if current_user.get("is_demo"):
        raise HTTPException(status_code=403, detail="Akun demo tidak dapat membuat pembayaran.")
    invitation = await get_owned_invitation(invitation_id, current_user["id"])
    plan_id = payload.plan_id or invitation["plan_id"]
    lock_id, lock_token = await acquire_package_capacity_lock(current_user["id"], plan_id)
    try:
        return await create_invitation_payment_locked(invitation_id, payload, current_user, invitation)
    finally:
        await release_package_capacity_lock(lock_id, lock_token)


async def create_invitation_payment_locked(invitation_id: str, payload: PaymentCreate, current_user: dict, invitation: dict):
    config = await get_billing_config()
    plan_id = payload.plan_id or invitation["plan_id"]
    plan = next((item for item in config["plans"] if item["id"] == plan_id and item.get("enabled", True)), None)
    method = next((item for item in config["payment_methods"] if item["id"] == payload.payment_method_id and item.get("enabled", True)), None)
    if plan is None or method is None:
        raise HTTPException(status_code=422, detail="Paket atau metode pembayaran tidak tersedia.")
    if plan.get("bulk_upload_enabled") and method.get("provider") != "midtrans":
        raise HTTPException(status_code=422, detail="Pembelian paket dengan limit bulk upload wajib menggunakan Midtrans Snap.")
    if method["provider"] == "manual" and not method.get("account_number"):
        raise HTTPException(status_code=503, detail="Detail metode transfer belum diatur oleh admin.")

    now = datetime.now(timezone.utc)
    existing_payment = await db.payment_orders.find_one({
        "owner_id": current_user["id"],
        "invitation_id": invitation_id,
        "status": "pending",
        "expires_at": {"$gt": now.isoformat()},
    }, {"_id": 0})
    if existing_payment:
        if existing_payment["payment_method"] == method["name"] and existing_payment.get("plan_id") == plan["id"]:
            return public_payment(existing_payment)
        raise HTTPException(status_code=409, detail="Selesaikan atau tunggu kedaluwarsa pembayaran yang sedang berlangsung sebelum mengganti paket atau metode.")

    current_expiry = invitation.get("active_until")
    currently_active = invitation.get("status") in {"active", "published"} and current_expiry and datetime.fromisoformat(current_expiry) > now
    if currently_active and plan["id"] != invitation.get("plan_id"):
        raise HTTPException(status_code=409, detail="Paket hanya dapat diganti setelah masa aktif undangan berakhir.")
    if not currently_active:
        active_count = await db.invitations.count_documents({
            "owner_id": current_user["id"],
            "plan_id": plan["id"],
            "status": {"$in": ["active", "published"]},
            "active_until": {"$gt": now.isoformat()},
            "id": {"$ne": invitation_id},
        })
        pending_count = await db.payment_orders.count_documents({
            "owner_id": current_user["id"],
            "plan_id": plan["id"],
            "status": "pending",
            "expires_at": {"$gt": now.isoformat()},
            "invitation_id": {"$ne": invitation_id},
        })
        if active_count + pending_count >= plan.get("max_invitations", 1):
            raise HTTPException(status_code=409, detail="Kuota undangan aktif paket ini sudah terpakai.")

    payment = {
        "id": str(uuid.uuid4()),
        "order_id": f"UND-{uuid.uuid4().hex[:20].upper()}",
        "owner_id": current_user["id"],
        "sales_owner_id": invitation.get("sales_owner_id", current_user["id"]),
        "affiliate_id": invitation.get("affiliate_id"),
        "invitation_id": invitation_id,
        "plan_id": plan["id"],
        "plan_name": plan["name"],
        "duration_days": plan["duration_days"],
        "package_entitlements": package_entitlements(plan),
        "amount": plan["price"],
        "payment_method": method["name"],
        "provider": method["provider"],
        "status": "pending",
        "created_at": now.isoformat(),
        "expires_at": (now + timedelta(hours=24)).isoformat(),
    }

    if method["provider"] == "manual":
        payment["manual_details"] = {
            "bank_name": method.get("bank_name"),
            "account_name": method.get("account_name"),
            "account_number": method.get("account_number"),
            "instructions": method.get("instructions"),
        }
    else:
        if not os.environ.get("MIDTRANS_SERVER_KEY"):
            raise HTTPException(status_code=503, detail="Checkout Midtrans belum dikonfigurasi.")
        mobile = re.sub(r"[\s()-]", "", payload.mobile or "")
        if mobile.startswith("0"):
            mobile = f"+62{mobile[1:]}"
        elif mobile.startswith("8"):
            mobile = f"+62{mobile}"
        elif mobile.startswith("62"):
            mobile = f"+{mobile}"
        digits = re.sub(r"\D", "", mobile)
        if mobile and not 8 <= len(digits) <= 15:
            raise HTTPException(status_code=422, detail="Nomor ponsel untuk pembayaran Midtrans tidak valid.")
        redirect_url = await create_midtrans_transaction(payment, current_user, mobile or None)
        payment["redirect_url"] = redirect_url
    await db.payment_orders.insert_one(payment)
    await db.invitations.update_one(
        {"id": invitation_id},
        {"$set": {"pending_payment_id": payment["id"], "updated_at": now.isoformat()}},
    )
    return public_payment(payment)


@api_router.get("/payments/{payment_id}")
async def get_payment(payment_id: str, current_user=Depends(get_current_user)):
    payment = await db.payment_orders.find_one({"id": payment_id, "owner_id": current_user["id"]}, {"_id": 0})
    if payment is None:
        raise HTTPException(status_code=404, detail="Pembayaran tidak ditemukan.")
    return public_payment(payment)


@api_router.post("/payments/midtrans/sync/{order_id}")
async def sync_midtrans_payment(order_id: str, current_user=Depends(get_current_user)):
    payment = await db.payment_orders.find_one(
        {"provider": "midtrans", "order_id": order_id, "owner_id": current_user["id"]},
        {"_id": 0},
    )
    if payment is None:
        raise HTTPException(status_code=404, detail="Pembayaran Midtrans tidak ditemukan.")
    if payment.get("status") == "paid":
        return public_payment(payment)

    transaction = await midtrans_request("GET", f"/v2/{order_id}/status")
    try:
        transaction_amount = Decimal(str(transaction["gross_amount"]))
    except (KeyError, InvalidOperation, TypeError):
        raise HTTPException(status_code=502, detail="Detail transaksi Midtrans tidak lengkap.") from None
    if (
        transaction.get("order_id") != order_id
        or transaction_amount != Decimal(payment["amount"])
        or transaction.get("currency", "IDR") != "IDR"
    ):
        raise HTTPException(status_code=400, detail="Transaksi Midtrans tidak sesuai dengan order.")

    transaction_status = str(transaction.get("transaction_status", "")).lower()
    fraud_status = str(transaction.get("fraud_status", "")).lower()
    if transaction_status == "settlement" or (transaction_status == "capture" and fraud_status == "accept"):
        if str(transaction.get("status_code")) != "200":
            raise HTTPException(status_code=400, detail="Status transaksi Midtrans belum berhasil.")
        await set_payment_status(payment, "paid", transaction_status)
    elif transaction_status in {"deny", "cancel", "expire", "failure"}:
        await set_payment_status(payment, "failed", transaction_status)
    else:
        await set_payment_status(payment, "pending", transaction_status)

    updated = await db.payment_orders.find_one(
        {"id": payment["id"], "owner_id": current_user["id"]},
        {"_id": 0},
    )
    return public_payment(updated or payment)


@api_router.post("/payments/{payment_id}/proof")
async def submit_transfer_reference(payment_id: str, payload: PaymentProof, current_user=Depends(get_current_user)):
    payment = await db.payment_orders.find_one(
        {"id": payment_id, "owner_id": current_user["id"], "provider": "manual", "status": "pending"},
        {"_id": 0},
    )
    if payment is None:
        raise HTTPException(status_code=404, detail="Pembayaran manual yang menunggu verifikasi tidak ditemukan.")
    if datetime.fromisoformat(payment["expires_at"]) <= datetime.now(timezone.utc):
        await set_payment_status(payment, "failed", "expired")
        raise HTTPException(status_code=409, detail="Batas waktu transfer telah berakhir. Buat order pembayaran baru.")
    await db.payment_orders.update_one(
        {"id": payment_id},
        {"$set": {"transfer_reference": payload.transfer_reference.strip(), "updated_at": datetime.now(timezone.utc).isoformat()}},
    )
    return {"status": "pending", "message": "Referensi transfer terkirim untuk diverifikasi admin."}


@api_router.post("/payments/midtrans/webhook")
async def midtrans_webhook(payload: dict):
    server_key = os.environ.get("MIDTRANS_SERVER_KEY", "").strip()
    if not server_key:
        raise HTTPException(status_code=503, detail="Gateway Midtrans belum dikonfigurasi.")
    required_fields = ("order_id", "status_code", "gross_amount", "signature_key")
    if any(not isinstance(payload.get(field), str) or not payload[field] for field in required_fields):
        raise HTTPException(status_code=400, detail="Notifikasi Midtrans tidak lengkap.")

    signature_source = f"{payload['order_id']}{payload['status_code']}{payload['gross_amount']}{server_key}"
    expected_signature = hashlib.sha512(signature_source.encode("utf-8")).hexdigest()
    if not hmac.compare_digest(expected_signature, payload["signature_key"].lower()):
        raise HTTPException(status_code=401, detail="Tanda tangan notifikasi Midtrans tidak valid.")

    payment = await db.payment_orders.find_one(
        {"provider": "midtrans", "order_id": payload["order_id"]},
        {"_id": 0},
    )
    if payment is None:
        raise HTTPException(status_code=404, detail="Order Midtrans tidak ditemukan.")

    transaction = await midtrans_request("GET", f"/v2/{payment['order_id']}/status")
    try:
        transaction_amount = Decimal(str(transaction["gross_amount"]))
    except (KeyError, InvalidOperation, TypeError):
        raise HTTPException(status_code=502, detail="Detail transaksi Midtrans tidak lengkap.") from None
    if (
        transaction.get("order_id") != payment["order_id"]
        or transaction_amount != Decimal(payment["amount"])
        or transaction.get("currency", "IDR") != "IDR"
    ):
        raise HTTPException(status_code=400, detail="Transaksi Midtrans tidak sesuai dengan order.")

    transaction_status = str(transaction.get("transaction_status", "")).lower()
    fraud_status = str(transaction.get("fraud_status", "")).lower()
    if transaction_status == "settlement" or (transaction_status == "capture" and fraud_status == "accept"):
        if str(transaction.get("status_code")) != "200":
            raise HTTPException(status_code=400, detail="Status transaksi Midtrans belum berhasil.")
        await set_payment_status(payment, "paid", transaction_status)
    elif transaction_status in {"deny", "cancel", "expire", "failure"}:
        await set_payment_status(payment, "failed", transaction_status)
    return {"status": "ok"}


@api_router.get("/admin/invitations")
async def list_all_invitations(_admin=Depends(require_admin)):
    return await db.invitations.find({}, {"_id": 0}).sort("created_at", -1).to_list(length=1000)


@api_router.patch("/admin/invitations/{invitation_id}")
async def admin_update_invitation(invitation_id: str, payload: AdminInvitationUpdate, _admin=Depends(require_admin)):
    invitation = await db.invitations.find_one({"id": invitation_id}, {"_id": 0})
    if invitation is None:
        raise HTTPException(status_code=404, detail="Undangan tidak ditemukan.")
    updates = payload.model_dump(exclude_unset=True)
    if "slug" in updates:
        updates["slug"] = slugify(updates["slug"] or "")
        if len(updates["slug"]) < 3:
            raise HTTPException(status_code=422, detail="Link undangan minimal 3 karakter.")
    updates = {key: value for key, value in updates.items() if value is not None}
    if updates:
        updates["updated_at"] = datetime.now(timezone.utc).isoformat()
        try:
            await db.invitations.update_one({"id": invitation_id}, {"$set": updates})
        except DuplicateKeyError:
            raise HTTPException(status_code=409, detail="Link tersebut sudah digunakan.") from None
    return await db.invitations.find_one({"id": invitation_id}, {"_id": 0})


@api_router.patch("/admin/invitations/{invitation_id}/activation")
async def admin_update_activation(invitation_id: str, payload: AdminActivationUpdate, _admin=Depends(require_admin)):
    invitation = await db.invitations.find_one({"id": invitation_id}, {"_id": 0})
    if invitation is None:
        raise HTTPException(status_code=404, detail="Undangan tidak ditemukan.")
    active_until = payload.active_until
    if payload.status in {"active", "published"} and (active_until is None or active_until <= datetime.now(timezone.utc)):
        raise HTTPException(status_code=422, detail="Tanggal masa aktif harus berada di masa depan.")
    updates = {"status": payload.status, "updated_at": datetime.now(timezone.utc).isoformat()}
    if active_until is not None:
        updates["active_until"] = active_until.astimezone(timezone.utc).isoformat()
    if payload.status in {"active", "published"} and not invitation.get("payment_id"):
        config = await get_billing_config()
        plan = next((item for item in config["plans"] if item["id"] == invitation.get("plan_id")), None)
        if plan:
            updates["package_entitlements"] = package_entitlements(plan)
    await db.invitations.update_one({"id": invitation_id}, {"$set": updates})
    return await db.invitations.find_one({"id": invitation_id}, {"_id": 0})


@api_router.get("/admin/payments")
async def list_admin_payments(_admin=Depends(require_admin)):
    payments = await db.payment_orders.find({}, {"_id": 0}).sort("created_at", -1).to_list(length=1000)
    return [public_payment(payment) | {
        "owner_id": payment["owner_id"],
        "invitation_id": payment["invitation_id"],
        "order_id": payment["order_id"],
        "provider": payment["provider"],
        "transfer_reference": payment.get("transfer_reference"),
    } for payment in payments]


@api_router.get("/admin/reseller/orders")
async def list_admin_reseller_orders(_admin=Depends(require_admin)):
    orders = await db.reseller_orders.find({}, {"_id": 0}).sort("created_at", -1).to_list(length=1000)
    return orders


@api_router.get("/admin/reseller/commissions")
async def list_admin_reseller_commissions(_admin=Depends(require_admin)):
    commissions = await db.reseller_commissions.find({}, {"_id": 0}).sort("created_at", -1).to_list(length=1000)
    results = []
    for commission in commissions:
        reseller = await db.users.find_one(
            {"id": commission["reseller_id"]},
            {"_id": 0, "full_name": 1, "email": 1},
        )
        order = await db.reseller_orders.find_one({"payment_id": commission["payment_id"]}, {"_id": 0})
        results.append(public_reseller_commission(commission) | {
            "reseller_name": reseller.get("full_name", "Reseller tidak tersedia") if reseller else "Reseller tidak tersedia",
            "reseller_email": reseller.get("email", "") if reseller else "",
            "customer_name": order.get("customer_name", "") if order else "",
            "selling_amount": commission["selling_amount"],
            "base_amount": commission["base_amount"],
            "payout_reference": commission.get("payout_reference"),
        })
    return results


@api_router.post("/admin/reseller/commissions/{commission_id}/payout")
async def mark_reseller_commission_paid(
    commission_id: str,
    payload: CommissionPayoutUpdate,
    _admin=Depends(require_admin),
):
    now = datetime.now(timezone.utc).isoformat()
    commission = await db.reseller_commissions.find_one(
        {"id": commission_id, "status": "payable"},
        {"_id": 0},
    )
    if commission is None:
        raise HTTPException(status_code=404, detail="Komisi yang belum dibayar tidak ditemukan.")
    result = await db.reseller_commissions.update_one(
        {"id": commission_id, "status": "payable"},
        {"$set": {
            "status": "paid",
            "payout_reference": payload.payout_reference,
            "paid_at": now,
            "paid_by": _admin["email"],
        }},
    )
    if not result.modified_count:
        raise HTTPException(status_code=409, detail="Status komisi sudah berubah. Muat ulang daftar komisi.")
    await write_audit_log(_admin, "reseller.commission.paid", "reseller_commission", commission_id, {
        "order_id": commission["order_id"],
        "amount": commission["amount"],
        "payout_reference": payload.payout_reference,
    })
    return {"status": "paid", "payout_reference": payload.payout_reference}


@api_router.get("/admin/audit-logs")
async def list_admin_audit_logs(_admin=Depends(require_admin)):
    return await db.audit_logs.find({}, {"_id": 0}).sort("created_at", -1).to_list(length=500)


@api_router.post("/admin/payments/{payment_id}/approve")
async def approve_manual_payment(payment_id: str, _admin=Depends(require_admin)):
    payment = await db.payment_orders.find_one({"id": payment_id, "provider": "manual"}, {"_id": 0})
    if payment is None or payment.get("status") != "pending":
        raise HTTPException(status_code=404, detail="Pembayaran manual pending tidak ditemukan.")
    if datetime.fromisoformat(payment["expires_at"]) <= datetime.now(timezone.utc):
        await set_payment_status(payment, "failed", "expired")
        raise HTTPException(status_code=409, detail="Pembayaran sudah kedaluwarsa dan tidak dapat disetujui.")
    if not payment.get("transfer_reference"):
        raise HTTPException(status_code=422, detail="Minta referensi transfer sebelum menyetujui pembayaran.")
    await set_payment_status(payment, "paid", "admin_approved")
    await write_audit_log(_admin, "payment.manually_approved", "payment", payment_id, {"order_id": payment["order_id"]})
    return {"status": "paid"}


@api_router.post("/status", response_model=StatusCheck)
async def create_status_check(payload: StatusCheckCreate):
    status = StatusCheck(**payload.model_dump())
    document = status.model_dump()
    document["timestamp"] = document["timestamp"].isoformat()
    await db.status_checks.insert_one(document)
    return status


@api_router.get("/status", response_model=list[StatusCheck])
async def get_status_checks():
    checks = await db.status_checks.find({}, {"_id": 0}).to_list(length=1000)
    for check in checks:
        if isinstance(check["timestamp"], str):
            check["timestamp"] = datetime.fromisoformat(check["timestamp"])
    return checks


app.include_router(api_router)

allowed_origins = [
    origin.strip()
    for origin in os.environ.get("CORS_ORIGINS", "http://localhost:3000").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=allowed_origins,
    allow_origin_regex=os.environ.get("CORS_ORIGIN_REGEX") or None,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger(__name__)
