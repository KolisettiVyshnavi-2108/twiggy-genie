import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_signup_login_me_and_logout_flow(client: AsyncClient) -> None:
    signup = await client.post(
        "/api/auth/signup",
        json={
            "email": "Riya@Example.com",
            "full_name": "Riya Sharma",
            "password": "strongpassword123",
            "diet": "veg",
            "allergens": ["Peanut", "peanut", " DAIRY "],
            "city": "Bengaluru",
            "budget_inr": 600,
        },
    )
    assert signup.status_code == 201
    token = signup.json()["token"]
    assert signup.json()["user"]["allergens"] == ["peanut", "dairy"]

    dup = await client.post(
        "/api/auth/signup",
        json={
            "email": "riya@example.com",
            "full_name": "Dup",
            "password": "strongpassword123",
        },
    )
    assert dup.status_code == 409

    bad_login = await client.post(
        "/api/auth/login",
        json={"email": "riya@example.com", "password": "wrong"},
    )
    assert bad_login.status_code == 401

    login = await client.post(
        "/api/auth/login",
        json={"email": "riya@example.com", "password": "strongpassword123"},
    )
    assert login.status_code == 200
    assert login.json()["token"]

    me = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["diet"] == "veg"

    logout = await client.post("/api/auth/logout", headers={"Authorization": f"Bearer {token}"})
    assert logout.status_code == 204

    me_after = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_after.status_code == 401


@pytest.mark.asyncio
@pytest.mark.parametrize("diet", ["veg", "jain", "eggetarian", "nonveg"])
async def test_eval_token_creates_isolated_user_for_all_diets(client: AsyncClient, diet: str) -> None:
    resp = await client.post(
        "/api/eval/token",
        json={"diet": diet, "allergens": ["peanut"], "city": "Bengaluru", "budget": 500},
    )
    assert resp.status_code == 201
    token = resp.json()["token"]
    assert isinstance(token, str) and len(token) > 20

    profile = await client.get("/api/profile", headers={"Authorization": f"Bearer {token}"})
    assert profile.status_code == 200
    assert profile.json()["diet"] == diet
    assert profile.json()["allergens"] == ["peanut"]
    assert profile.json()["budget_inr"] == 500


@pytest.mark.asyncio
async def test_profile_update_persists(client: AsyncClient) -> None:
    tok = (
        await client.post(
            "/api/eval/token",
            json={"diet": "nonveg", "allergens": [], "city": "Mumbai", "budget": 800},
        )
    ).json()["token"]

    updated = await client.put(
        "/api/profile",
        headers={"Authorization": f"Bearer {tok}"},
        json={"diet": "jain", "allergens": ["Tree_Nut"], "city": "Pune", "budget_inr": 450},
    )
    assert updated.status_code == 200
    data = updated.json()
    assert data["diet"] == "jain"
    assert data["allergens"] == ["tree_nut"]
    assert data["city"] == "Pune"
    assert data["budget_inr"] == 450
