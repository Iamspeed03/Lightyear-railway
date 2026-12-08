pub mod health;
pub mod quote;
pub mod swap;
pub mod transactions;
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
            Ok(Json(value)) => Ok(Self(value)),
            Err(_err @ JsonRejection::BytesRejection(_)) => Err(AppError::BadRequest(
                "Request payload too large".to_string(),
            )),
            Err(_) => Err(AppError::BadRequest("Invalid request payload".to_string())),
        }
    }
}
