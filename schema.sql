CREATE TABLE IF NOT EXISTS measurements (
    id SERIAL PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    garment_type VARCHAR(40) NOT NULL DEFAULT 'top',
    model_version VARCHAR(40) NOT NULL,
    bust_cm DOUBLE PRECISION NOT NULL,
    estimated_flat_chest_width_cm DOUBLE PRECISION NOT NULL,
    length_cm DOUBLE PRECISION NOT NULL,
    sleeve_length_cm DOUBLE PRECISION NOT NULL,
    image_filename VARCHAR(255),
    notes TEXT
);
