import sys, io
sys.path.insert(0, 'C:/Users/HP/Desktop/SmartMed_New/preprocessing')
from PIL import Image
import cv2, numpy as np
from preprocess_service import decode_image

for i in range(1, 7):
    path = f'C:/Users/HP/Desktop/SmartMed_New/backend/test-barcodes/medicine_{i}.png'
    pil = Image.open(path).convert('RGB')
    img_bgr = cv2.cvtColor(np.array(pil), cv2.COLOR_RGB2BGR)
    r = decode_image(img_bgr)
    text = r[0]['text'] if r else 'NO DECODE'
    print(f'medicine_{i}.png: {text}')
