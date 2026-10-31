<#
  Stops classic Outlook's Object Model Guard from prompting ("A program is
  trying to access email address information... Allow / Deny"), which blocks
  the COM automation this worker relies on. Writes the per-user Outlook
  security policy keys (AdminSecurityMode 3 = use these policy values,
  2 = automatically approve) for every installed Office version. Only
  appropriate on a VM dedicated to rendering previews. Idempotent.
#>
$ErrorActionPreference = 'Stop'
$values = @{
  AdminSecurityMode                   = 3
  ObjectModelGuard                    = 2
  PromptOOMSend                       = 2
  PromptOOMAddressBookAccess          = 2
  PromptOOMAddressInformationAccess   = 2
  PromptOOMSaveAs                     = 2
  PromptOOMFormulaAccess              = 2
  PromptOOMMeetingTaskRequestResponse = 2
  PromptOOMCustomAction               = 2
  PromptSimpleMAPISend                = 2
  PromptSimpleMAPINameResolve         = 2
  PromptSimpleMAPIOpenMessage         = 2
}
$versions = @('16.0')
$installed = Get-ChildItem 'HKCU:\Software\Microsoft\Office' -ErrorAction SilentlyContinue | Where-Object { $_.PSChildName -match '^\d+\.\d+$' } | ForEach-Object { $_.PSChildName }
$versions = @($versions + $installed | Sort-Object -Unique)
foreach ($version in $versions) {
  foreach ($root in @("HKCU:\Software\Policies\Microsoft\Office\$version\Outlook\Security", "HKCU:\Software\Microsoft\Office\$version\Outlook\Security")) {
    New-Item -Path $root -Force | Out-Null
    foreach ($name in $values.Keys) {
      New-ItemProperty -Path $root -Name $name -Value $values[$name] -PropertyType DWord -Force | Out-Null
    }
  }
  Write-Host "Outlook ${version}: programmatic access trusted for $([Environment]::UserName)"
}
