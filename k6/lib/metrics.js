import { Counter, Rate, Trend } from 'k6/metrics';

/** Métricas de negocio propias, además de las de HTTP que k6 mide solo. */
export const flowErrors = new Rate('flow_errors');
export const flowDuration = new Trend('flow_duration', true);
export const productsViewed = new Counter('products_viewed');
