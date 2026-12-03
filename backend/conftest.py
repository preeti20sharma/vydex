from __future__ import annotations

from collections.abc import Callable

import pytest
from rest_framework.test import APIClient

from apps.accounts.factories import MembershipFactory, OrganizationFactory, UserFactory
from apps.accounts.models import Membership, Organization, User
from apps.core.roles import Role


@pytest.fixture
def api_client() -> APIClient:
    return APIClient()


@pytest.fixture
def org(db: None) -> Organization:
    return OrganizationFactory.create(name="Acme Learning")


@pytest.fixture
def other_org(db: None) -> Organization:
    return OrganizationFactory.create(name="Rival Media")


@pytest.fixture
def owner(org: Organization) -> User:
    membership: Membership = MembershipFactory.create(organization=org, role=Role.OWNER)
    return membership.user


@pytest.fixture
def owner_client(api_client: APIClient, owner: User) -> APIClient:
    api_client.force_authenticate(owner)
    api_client.force_login(owner)
    return api_client


@pytest.fixture
def make_member(db: None) -> Callable[..., User]:
    def _make(org: Organization, role: str = Role.UPLOADER) -> User:
        user: User = UserFactory.create()
        MembershipFactory.create(organization=org, user=user, role=role)
        return user

    return _make
