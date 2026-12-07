from app.automatic_measurement import detect_checkerboard_homography

result = detect_checkerboard_homography(
    image_path="D:\\One Drive\\OneDrive\\Pictures\\pant_02_checksfront.jpg",
    image_width=1440,
    image_height=1080,
    square_size_mm=23.0,
)

print("Detected corners:", result["detected_corners"])
print("Expected corners:", result["expected_corners"])
print("Reprojection error:", result["reprojection_error_cm"], "cm")
print("Calibration method:", result["method"])