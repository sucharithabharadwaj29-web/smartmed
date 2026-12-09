/**
 * Proxy client for the Python OpenCV preprocessing service.
 * The preprocessing service runs on localhost:5001 (configurable via
 * PREPROCESS_SERVICE_URL in .env).
 *
 * This module is intentionally thin: it forwards the base64 image,
 * returns the raw pipeline result, and handles connection failures
 * gracefully so the frontend can degrade to "enhanced scan unavailable".
 */

import http from 'http';
import { logger } from '../utils/logger';

const DEFAULT_SERVICE_URL = 'http://localhost:5001';
const DEFAULT_TIMEOUT_MS  = 15000;

function getServiceUrl(): string {
  return process.env.PREPROCESS_SERVICE_URL || DEFAULT_SERVICE_URL;
}

function getTimeoutMs(): number {
  return parseInt(process.env.PREPROCESS_TIMEOUT_MS || String(DEFAULT_TIMEOUT_MS));
}

export interface PreprocessResult {
  success: boolean;
  text?: string;
  format?: string;
  winning_stage?: string;
  variants_tried?: number;
  pipeline_log?: Array<{ stage: string; decoded: boolean; time_ms: number; text?: string }>;
  total_ms?: number;
  error?: string;
  error_type?: string;          // Part A: GLARE_DETECTED | SEVERE_DISTORTION | BARCODE_STRUCTURE_MISSING | LOCALISATION_FAILED | UNREADABLE
  service_unavailable?: boolean;
  multiframe?: {                 // Part B: present only on /preprocess_multiframe responses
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

export async function preprocessAndDecode(imageBase64: string): Promise<PreprocessResult> {
  const body = JSON.stringify({ image: imageBase64 });
  const serviceUrl = getServiceUrl();
  const timeoutMs  = getTimeoutMs();

  return new Promise((resolve) => {
    const url = new URL(`${serviceUrl}/preprocess`);

    const req = http.request(
      {
        hostname: url.hostname,
        port:     parseInt(url.port || '5001'),
        path:     url.pathname,
        method:   'POST',
        headers:  {
          'Content-Type':   'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
        timeout: timeoutMs,
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data) as PreprocessResult;
            resolve(parsed);
          } catch {
            resolve({ success: false, error: 'Invalid JSON from preprocessing service' });
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      logger.warn('Preprocessing service timed out after %dms', getTimeoutMs());
      resolve({ success: false, error: 'Preprocessing service timed out', service_unavailable: true });
    });

    req.on('error', (err) => {
      logger.warn('Preprocessing service unreachable: %s', err.message);
      resolve({ success: false, error: 'Preprocessing service unavailable', service_unavailable: true });
    });

    req.write(body);
    req.end();
  });
}

export async function checkPreprocessHealth(): Promise<{ available: boolean; details?: object }> {
  const serviceUrl = getServiceUrl();
  return new Promise((resolve) => {
    const url = new URL(`${serviceUrl}/health`);

    const req = http.request(
      {
        hostname: url.hostname,
        port:     parseInt(url.port || '5001'),
        path:     url.pathname,
        method:   'GET',
        timeout:  3000,
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          try {
            resolve({ available: true, details: JSON.parse(data) });
          } catch {
            resolve({ available: true });
          }
        });
      }
    );

    req.on('timeout', () => { req.destroy(); resolve({ available: false }); });
    req.on('error',   ()  => resolve({ available: false }));
    req.end();
  });
}

/** POST /preprocess_multiframe — experimental multi-frame de-glare */
export async function preprocessMultiframe(
  framesBase64: string[],
  scanMethod: string = 'camera',
): Promise<PreprocessResult> {
  const body       = JSON.stringify({ frames: framesBase64, scanMethod });
  const serviceUrl = getServiceUrl();
  const timeoutMs  = getTimeoutMs() * 2;   // allow extra time for multi-frame

  return new Promise((resolve) => {
    const url = new URL(`${serviceUrl}/preprocess_multiframe`);

    const req = http.request(
      {
        hostname: url.hostname,
        port:     parseInt(url.port || '5001'),
        path:     url.pathname,
        method:   'POST',
        headers:  {
          'Content-Type':   'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
        timeout: timeoutMs,
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          try {
            resolve(JSON.parse(data) as PreprocessResult);
          } catch {
            resolve({ success: false, error: 'Invalid JSON from multi-frame service' });
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      resolve({ success: false, error: 'Multi-frame service timed out', service_unavailable: true });
    });
    req.on('error', (err) => {
      logger.warn('Multi-frame service unreachable: %s', err.message);
      resolve({ success: false, error: 'Multi-frame service unavailable', service_unavailable: true });
    });

    req.write(body);
    req.end();
  });
}
