import { Router } from 'express';
import { decode, history, getScan, clearHistory } from '../controllers/scanController';
import { preprocessScan, preprocessHealth, preprocessMultiframeScan } from '../controllers/preprocessController';

const router = Router();

// POST /api/scan/decode - decode raw barcode text and look up medicine
router.post('/decode', decode);

// POST /api/scan/preprocess - image preprocessing + OpenCV pipeline + decode
router.post('/preprocess', preprocessScan);

// POST /api/scan/preprocess-multiframe - experimental multi-frame de-glare
router.post('/preprocess-multiframe', preprocessMultiframeScan);

// GET /api/scan/preprocess-health - check if Python preprocessing service is up
router.get('/preprocess-health', preprocessHealth);

// GET /api/scan/history - scan history list
router.get('/history', history);

// DELETE /api/scan/history - clear history
router.delete('/history', clearHistory);

// GET /api/scan/history/:id - single scan record
router.get('/history/:id', getScan);

export default router;
