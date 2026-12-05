package models

// QuoteResponse matches the JSON returned by the Jupiter v6 /quote endpoint
type QuoteResponse struct {
	InputMint            string      `json:"inputMint"`
	InAmount             string      `json:"inAmount"`
	OutputMint           string      `json:"outputMint"`
	OutAmount            string      `json:"outAmount"`
	OtherAmountThreshold string      `json:"otherAmountThreshold"`
	SwapMode             string      `json:"swapMode"`
	SlippageBps          int         `json:"slippageBps"`
	PriceImpactPct       string      `json:"priceImpactPct"`
	RoutePlan            []RoutePlan `json:"routePlan"`
}

type RoutePlan struct {
	SwapInfo SwapInfo `json:"swapInfo"`
	Percent  int      `json:"percent"`
}

type SwapInfo struct {
	AmmKey     string `json:"ammKey"`
	Label      string `json:"label"` // e.g., "Orca", "Raydium"
	InputMint  string `json:"inputMint"`
	OutputMint string `json:"outputMint"`
	InAmount   string `json:"inAmount"`
	OutAmount  string `json:"outAmount"`
	FeeAmount  string `json:"feeAmount"`
	FeeMint    string `json:"feeMint"`
}

// SwapRequest is the payload we send to Jupiter to build the transaction
type SwapRequest struct {
	UserPublicKey string        `json:"userPublicKey"`
	QuoteResponse QuoteResponse `json:"quoteResponse"`
}

// SwapResponse contains the base64 encoded transaction ready to be signed
type SwapResponse struct {
	SwapTransaction string `json:"swapTransaction"`
}
