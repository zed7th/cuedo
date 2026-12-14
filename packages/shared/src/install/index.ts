/// <reference path="./templates.d.ts" />
import shell from './install.sh' with { type: 'text' };
import powershell from './install.ps1' with { type: 'text' };

export const installers = { 'install.sh': shell, 'install.ps1': powershell };
