pub mod balances;
pub mod health;
pub mod orders;
pub mod portfolio;
pub mod pulse;
pub mod quote;
pub mod status;
pub mod swap;
pub mod token_analytics;
pub mod transactions;
pub mod user_prefs;
pub mod users;

use axum::{
    Json,
    extract::{FromRequest, Request, rejection::JsonRejection},
};
use serde::de::DeserializeOwned;

use crate::error::AppError;

/// Shared JSON extractor converting Axum `JsonRejection` into `400 Bad Request`.
pub struct AppJson<T>(pub T);

impl<S, T> FromRequest<S> for AppJson<T>
where
    T: DeserializeOwned,
    S: Send + Sync,
{
    type Rejection = AppError;

    async fn from_request(req: Request, state: &S) -> Result<Self, Self::Rejection> {
        match Json::<T>::from_request(req, state).await {
            Ok(Json(val)) => Ok(Self(val)),
            Err(JsonRejection::JsonDataError(err)) => {
                Err(AppError::BadRequest(format!("Invalid JSON payload: {err}")))
            }
            Err(JsonRejection::JsonSyntaxError(err)) => {
                Err(AppError::BadRequest(format!("Malformed JSON payload: {err}")))
            }
            Err(JsonRejection::MissingJsonContentType(_)) => Err(AppError::BadRequest(
                "Content-Type: application/json is required".to_string(),
            )),
            Err(err) => Err(AppError::BadRequest(err.body_text())),
        }
    }
}
