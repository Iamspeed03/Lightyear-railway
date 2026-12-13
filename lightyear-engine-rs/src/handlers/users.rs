use std::sync::Arc;

use axum::{
    Json,
    body::Bytes,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use subtle::ConstantTimeEq;

use crate::{
    error::AppError,
    handlers::AppJson,
    models::user::{CreateUserRequest, KycRequest, is_valid_pan},
    repository::{self, RepoError},
    state::AppState,
};

#[derive(Debug, Deserialize)]
pub struct GetMeQuery {
    pub privy_id: Option<String>,
}

#[derive(Debug, Serialize)]
struct CreateUserResponse {
    status: &'static str,
    message: &'static str,
    user_id: i32,
    privy_id: String,
    wallet: String,
    #[serde(rename = "kycVerified")]
    kyc_verified: bool,
}

/// `POST /api/users` — upserts user by `privy_id` and returns `201 Created`.
pub async fn handle_create_user(
    State(state): State<Arc<AppState>>,
    AppJson(req): AppJson<CreateUserRequest>,
) -> Result<impl IntoResponse, AppError> {
    let privy_id = req.privy_id.trim();
    let solana_wallet = req.solana_wallet.trim();

    if privy_id.is_empty() {
        return Err(AppError::BadRequest("Privy ID is required".to_string()));
    }
    if solana_wallet.is_empty() {
        return Err(AppError::BadRequest(
            "Solana wallet is required".to_string(),
        ));
    }

    let user = repository::create_user(&state.db, privy_id, solana_wallet, req.kyc_verified)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "handle_create_user failed");
            AppError::Internal("Failed to create/update user".to_string())
        })?;

    Ok((
        StatusCode::CREATED,
        Json(CreateUserResponse {
            status: "success",
            message: "User authenticated and saved",
            user_id: user.id,
            privy_id: user.privy_id,
            wallet: user.solana_wallet,
            kyc_verified: user.kyc_verified,
        }),
    ))
}

/// `GET /api/users/me?privy_id=...` — returns user profile (`pan_number` omitted when empty).
pub async fn handle_get_me(
    State(state): State<Arc<AppState>>,
    Query(query): Query<GetMeQuery>,
) -> Result<impl IntoResponse, AppError> {
    let privy_id = query.privy_id.unwrap_or_default();
    let privy_id = privy_id.trim();
    if privy_id.is_empty() {
        return Err(AppError::BadRequest("privy_id required".to_string()));
    }

    let user = repository::get_user_by_privy_id(&state.db, privy_id)
        .await
        .map_err(|err| match err {
            RepoError::NotFound => AppError::NotFound("User not found".to_string()),
            other => {
                tracing::error!(error = %other, "handle_get_me failed");
                AppError::Internal("Failed to fetch user".to_string())
            }
        })?;

    Ok((StatusCode::OK, Json(user)))
}

/// `POST /api/users/kyc` — stores PAN number and returns `{"status":"pending"}`.
pub async fn handle_submit_kyc(
    State(state): State<Arc<AppState>>,
    AppJson(req): AppJson<KycRequest>,
) -> Result<impl IntoResponse, AppError> {
    let (privy_id, pan_number) = validate_kyc_fields(&req)?;

    repository::submit_kyc(&state.db, &privy_id, &pan_number)
        .await
        .map_err(|err| match err {
            RepoError::NotFound => AppError::NotFound("User not found".to_string()),
            other => {
                tracing::error!(error = %other, "handle_submit_kyc failed");
                AppError::Internal("Failed to submit KYC".to_string())
            }
        })?;

    Ok((StatusCode::OK, Json(json!({ "status": "pending" }))))
}

/// `POST /api/admin/kyc/approve` — constant-time `X-Admin-Secret` auth guard + KYC approval.
pub async fn handle_approve_kyc(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<impl IntoResponse, AppError> {
    let Some(admin_secret) = state
        .config
        .admin_secret
        .as_deref()
        .filter(|s| !s.is_empty())
    else {
        return Err(AppError::ServiceUnavailable(
            "Admin endpoint is not configured".to_string(),
        ));
    };

    let provided = headers
        .get("X-Admin-Secret")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");

    if !bool::from(provided.as_bytes().ct_eq(admin_secret.as_bytes())) {
        return Err(AppError::Unauthorized);
    }

    let req: KycRequest = serde_json::from_slice(&body)
        .map_err(|_| AppError::BadRequest("Invalid request".to_string()))?;
    let (privy_id, pan_number) = validate_kyc_fields(&req)?;

    repository::update_user_kyc(&state.db, &privy_id, &pan_number)
        .await
        .map_err(|err| match err {
            RepoError::NotFound => AppError::NotFound("User not found".to_string()),
            other => {
                tracing::error!(error = %other, "handle_approve_kyc failed");
                AppError::Internal("Failed to approve KYC".to_string())
            }
        })?;

    Ok((StatusCode::OK, Json(json!({ "status": "approved" }))))
}

fn validate_kyc_fields(req: &KycRequest) -> Result<(String, String), AppError> {
    let privy_id = req.privy_id.trim().to_string();
    let pan_number = req.pan_number.trim().to_ascii_uppercase();

    if privy_id.is_empty() {
        return Err(AppError::BadRequest("privy_id is required".to_string()));
    }
    if !is_valid_pan(&pan_number) {
        return Err(AppError::BadRequest(
            "Invalid PAN format. Must be like ABCDE1234F".to_string(),
        ));
    }

    Ok((privy_id, pan_number))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{build_router, tests::test_state_with_config};
    use axum::{
        body::Body,
        http::{Method, Request},
    };
    use chrono::TimeZone;
    use tower::ServiceExt;

    #[test]
    fn test_user_omitempty_pan_and_rfc3339() {
        let ts = chrono::Utc.with_ymd_and_hms(2026, 12, 8, 7, 0, 0).unwrap();
        let without_pan = crate::models::user::User {
            id: 1,
            privy_id: "did:privy:1".to_string(),
            solana_wallet: "Wallet1".to_string(),
            pan_number: String::new(),
            kyc_verified: false,
            created_at: ts,
        };
        let json_str = serde_json::to_string(&without_pan).unwrap();
        assert!(!json_str.contains("pan_number"));
        assert!(json_str.contains("2026-12-08T07:00:00Z"));

        let with_pan = crate::models::user::User {
            pan_number: "ABCDE1234F".to_string(),
            ..without_pan
        };
        let json_with_pan = serde_json::to_string(&with_pan).unwrap();
        assert!(json_with_pan.contains("\"pan_number\":\"ABCDE1234F\""));
    }

    #[tokio::test]
    async fn test_approve_kyc_auth_guard() {
        // Case 1: ADMIN_SECRET unset -> 503
        let app_no_secret = build_router(test_state_with_config(None));
        let res = app_no_secret
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/admin/kyc/approve")
                    .header("Content-Type", "application/json")
                    .body(Body::from(r#"{"privy_id":"u1","pan_number":"ABCDE1234F"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::SERVICE_UNAVAILABLE);

        // Case 2: Wrong or missing header -> 401
        let app_with_secret =
            build_router(test_state_with_config(Some("super-secret".to_string())));
        let res_wrong = app_with_secret
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/admin/kyc/approve")
                    .header("Content-Type", "application/json")
                    .header("X-Admin-Secret", "wrong-secret")
                    .body(Body::from(r#"{"privy_id":"u1","pan_number":"ABCDE1234F"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res_wrong.status(), StatusCode::UNAUTHORIZED);

        let res_missing = app_with_secret
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/admin/kyc/approve")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res_missing.status(), StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn test_create_user_and_kyc_validation() {
        let app = build_router(test_state_with_config(None));

        let res_bad_user = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/users")
                    .header("Content-Type", "application/json")
                    .body(Body::from(r#"{"privy_id":"","solana_wallet":"Wallet1"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res_bad_user.status(), StatusCode::BAD_REQUEST);

        let res_bad_pan = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/users/kyc")
                    .header("Content-Type", "application/json")
                    .body(Body::from(r#"{"privy_id":"u1","pan_number":"INVALID"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res_bad_pan.status(), StatusCode::BAD_REQUEST);

        let res_missing_me = app
            .oneshot(
                Request::builder()
                    .method(Method::GET)
                    .uri("/api/users/me")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res_missing_me.status(), StatusCode::BAD_REQUEST);
    }
}
