import { faker } from '@faker-js/faker';

/**
 * Generadores de datos dinámicos. Usa datos estáticos (JSON) para lo que debe ser estable
 * y factories para lo que debe ser único en cada ejecución (evita colisiones entre pruebas).
 */
export interface CustomerData {
  firstName: string;
  lastName: string;
  postalCode: string;
  email: string;
}

export function buildCustomer(overrides: Partial<CustomerData> = {}): CustomerData {
  return {
    firstName: faker.person.firstName(),
    lastName: faker.person.lastName(),
    postalCode: faker.location.zipCode(),
    email: faker.internet.email().toLowerCase(),
    ...overrides,
  };
}

/** Fija la semilla para reproducir un fallo: FAKER_SEED=123 npx playwright test */
if (process.env.FAKER_SEED) faker.seed(Number(process.env.FAKER_SEED));
