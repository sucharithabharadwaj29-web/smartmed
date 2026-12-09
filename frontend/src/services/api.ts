import axios, { AxiosError } from 'axios';
import type { Medicine, ScanRecord, ScanResult } from '../types';

const api = axios.create({
  baseURL: '/api',
  timeout: 20000,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    if (error.code === 'ECONNABORTED') {
      throw new Error('Request timed out. The server may be unavailable.');
    }
    if (!error.response) {
      throw new Error('Cannot connect to SmartMed server. Please check if the backend is running.');
    }
    throw error;
  }
);

// --- Health ---
export async function checkHealth(): Promise<{ status: string; database: { status: string } }> {
  const { data } = await api.get('/health');
  return data;
}

// --- Medicines ---
export async function listMedicines(
  page = 1,
  limit = 20,
  search?: string
): Promise<{ medicines: Medicine[]; total: number; pages: number; page: number }> {
  const params: Record<string, string | number> = { page, limit };
  if (search) params.search = search;
  const { data } = await api.get('/medicines', { params });
  return data;
}

export async function getMedicineById(id: string): Promise<Medicine> {
  const { data } = await api.get(`/medicines/${id}`);
  return data.medicine;
}

export async function lookupMedicine(query: {
  gtin?: string;
  batchNumber?: string;
}): Promise<Medicine> {
  const { data } = await api.post('/medicines/lookup', query);
  return data.medicine;
}

// --- Standard scan decode (raw barcode text) ---
export async function decodeBarcode(payload: {
  rawData: string;
  symbology: 'QR_CODE' | 'DATA_MATRIX' | 'UNKNOWN';
  scanMethod: 'camera' | 'upload';
  sessionId?: string;
}): Promise<ScanResult> {
  try {
    const { data } = await api.post('/scan/decode', payload);
    return data as ScanResult;
  } catch (error) {
    const axiosError = error as AxiosError<{ success: boolean; error: string; details?: string[] }>;
    if (axiosError.response) {
      return {
        success: false,
        error: axiosError.response.data?.error || 'Scan failed',
        details: axiosError.response.data?.details,
      } as ScanResult;
    }
    throw error;
  }
}

// --- Enhanced scan via OpenCV preprocessing service ---
export interface PreprocessMeta {
  winning_stage: string;
  variants_tried: number;
  total_ms: number;
  pipeline_log?: Array<{ stage: string; decoded: boolean; time_ms: number }>;
}

export interface EnhancedScanResult extends ScanResult {
  preprocessing?: PreprocessMeta;
  service_unavailable?: boolean;
  multiframe?: {
    frames_received: number;
    frames_accepted: number;
    frames_rejected: number;
    mean_shift_px: number;
    composite_glare_before?: number;
    composite_glare_after?: number;
    source?: string;
    note?: string;
  };
}

export async function preprocessAndDecode(payload: {
  image: string;          // base64-encoded image (may include data-URL prefix)
  scanMethod?: 'camera' | 'upload';
  sessionId?: string;
}): Promise<EnhancedScanResult> {
  try {
    const { data } = await api.post('/scan/preprocess', {
      image:      payload.image,
      scanMethod: payload.scanMethod ?? 'upload',
      sessionId:  payload.sessionId,
    }, { timeout: 20000 });
    return data as EnhancedScanResult;
  } catch (error) {
    const axiosError = error as AxiosError<{
      success: boolean;
      error: string;
      service_unavailable?: boolean;
      preprocessing?: PreprocessMeta;
    }>;
    if (axiosError.response) {
      return {
        success:             false,
        error:               axiosError.response.data?.error || 'Enhanced scan failed',
        service_unavailable: axiosError.response.data?.service_unavailable,
        preprocessing:       axiosError.response.data?.preprocessing,
      };
    }
    return { success: false, error: 'Enhanced scanning service unreachable' };
  }
}

export async function checkPreprocessHealth(): Promise<{ available: boolean }> {
  try {
    const { data } = await api.get('/scan/preprocess-health', { timeout: 4000 });
    return { available: data.available === true };
  } catch {
    return { available: false };
  }
}

/** POST /api/scan/preprocess-multiframe — experimental multi-frame de-glare */
export async function preprocessMultiframeApi(payload: {
  frames: string[];              // base64 data-URL encoded frames
  scanMethod?: 'camera' | 'upload';
  sessionId?: string;
}): Promise<EnhancedScanResult> {
  try {
    const { data } = await api.post('/scan/preprocess-multiframe', {
      frames:     payload.frames,
      scanMethod: payload.scanMethod ?? 'camera',
      sessionId:  payload.sessionId,
    }, { timeout: 40000 });
    return data as EnhancedScanResult;
  } catch (error) {
    const axiosError = error as AxiosError<{
      success: boolean; error: string;
      service_unavailable?: boolean; error_type?: string;
    }>;
    if (axiosError.response) {
      return {
        success:             false,
        error:               axiosError.response.data?.error || 'Multi-frame scan failed',
        error_type:          axiosError.response.data?.error_type as ScanResult['error_type'],
        service_unavailable: axiosError.response.data?.service_unavailable,
      };
    }
    return { success: false, error: 'Multi-frame service unreachable' };
  }
}

// --- Scan History ---
export async function getScanHistory(
  page = 1,
  limit = 20,
  sessionId?: string
): Promise<{ scans: ScanRecord[]; total: number; pages: number }> {
  const params: Record<string, string | number> = { page, limit };
  if (sessionId) params.sessionId = sessionId;
  const { data } = await api.get('/scan/history', { params });
  return data;
}

export async function getScanById(id: string): Promise<ScanRecord> {
  const { data } = await api.get(`/scan/history/${id}`);
  return data.scan;
}

export async function clearScanHistory(sessionId?: string): Promise<number> {
  const params = sessionId ? { sessionId } : {};
  const { data } = await api.delete('/scan/history', { params });
  return data.deleted;
}
