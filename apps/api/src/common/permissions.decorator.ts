import { SetMetadata } from '@nestjs/common';

export const REQUIRED_PERMISSIONS = 'requiredPermissions';
export const RequirePermissions = (...codes: string[]) => SetMetadata(REQUIRED_PERMISSIONS, codes);

export const REQUIRED_ANY_PERMISSIONS = 'requiredAnyPermissions';
export const RequireAnyPermissions = (...codes: string[]) => SetMetadata(REQUIRED_ANY_PERMISSIONS, codes);
