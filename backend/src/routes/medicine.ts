import { Router } from 'express';
import { lookup, getById, listMedicines, updateById, deleteById } from '../controllers/medicineController';

const router = Router();

// POST /api/medicines/lookup - look up by GTIN and/or batch
router.post('/lookup', lookup);

// PUT /api/medicines/:id - update a medicine record (partial)
router.put('/:id', updateById);

// DELETE /api/medicines/:id - delete a medicine record
router.delete('/:id', deleteById);

// GET /api/medicines - list all medicines (paginated)
router.get('/', listMedicines);

// GET /api/medicines/:id - get one by MongoDB ID
router.get('/:id', getById);

export default router;
