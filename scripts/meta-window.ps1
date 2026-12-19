$ErrorActionPreference = 'Stop'
if (-not [Console]::IsOutputRedirected -or -not [Console]::IsInputRedirected) { throw 'Start via scripts/meta-setup.ts --window' }
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$form = [Windows.Forms.Form]::new()
$form.Text = 'your Meta app  /  Messenger'
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.Font = [Drawing.Font]::new('Segoe UI',10)
$form.AutoScaleMode = 'Dpi'
$form.ClientSize = [Drawing.Size]::new(536,490)
$form.BackColor = [Drawing.Color]::FromArgb(21,35,58)
$form.ForeColor = [Drawing.Color]::White
function New-SetupControl($kind,$caption,$left,$top,$width,$height) {
  $control = New-Object ("System.Windows.Forms." + $kind)
  $control.Text = $caption
  $control.SetBounds($left,$top,$width,$height)
  if ($kind -eq 'Button') {
    $control.FlatStyle = 'Flat'
    $control.FlatAppearance.BorderSize = 0
    $control.BackColor = [Drawing.Color]::FromArgb(52,74,105)
    $control.Cursor = [Windows.Forms.Cursors]::Hand
  } elseif ($kind -eq 'TextBox') {
    $control.UseSystemPasswordChar = $true
    $control.ShortcutsEnabled = $true
    $control.MaxLength = 16384
  }
  $form.Controls.Add($control)
  return $control
}
$title = New-SetupControl Label 'Connect Facebook Messenger' 26 19 490 36
$title.Font = [Drawing.Font]::new('Segoe UI',16,[Drawing.FontStyle]::Bold)
$caption = New-SetupControl Label 'Copy each value from Meta. Both fields stay hidden.' 27 58 480 26
$secretLabel = New-SetupControl Label '1   App Secret' 27 99 215 24
$secretStatus = New-SetupControl Label 'Empty' 250 99 257 24
$secret = New-SetupControl TextBox '' 29 126 374 30
$pasteSecret = New-SetupControl Button 'Paste' 413 124 94 30
$tokenLabel = New-SetupControl Label '2   Page access token' 27 176 215 24
$tokenStatus = New-SetupControl Label 'Empty' 250 176 257 24
$token = New-SetupControl TextBox '' 29 203 374 30
$pasteToken = New-SetupControl Button 'Paste' 413 201 94 30
$help = New-SetupControl Label 'Check Page sends only the Page token to Meta to look up the Page name and ID. Save stores both values privately on this PC.' 27 250 480 62
$status = New-SetupControl Label '' 27 320 480 92
$cancel = New-SetupControl Button 'Cancel' 28 429 100 36
$submit = New-SetupControl Button 'Check Page' 325 429 182 36
$submit.BackColor = [Drawing.Color]::FromArgb(160,215,255)
$submit.ForeColor = $form.BackColor
$cancel.DialogResult = 'Cancel'
$form.CancelButton = $cancel
$script:checked = $false
function Update-SetupFields {
  $script:checked = $false
  $submit.Text = 'Check Page'
  $status.Text = ''
  foreach ($pair in @(@($secret,$secretStatus),@($token,$tokenStatus))) {
    $label = $pair[1]
    $label.TextAlign = 'TopRight'
    $n = $pair[0].Text.Trim().Length
    $label.Text = if ($n) { "Received ($n characters)" } else { 'Empty' }
    $label.ForeColor = if ($n) { [Drawing.Color]::Aquamarine } else { [Drawing.Color]::LightSteelBlue }
  }
  $submit.Enabled = ($secret.Text.Trim().Length -gt 0 -and $token.Text.Trim().Length -gt 0)
}
function Set-SetupPaste($box) {
  try {
    if (-not [Windows.Forms.Clipboard]::ContainsText()) { $status.Text = 'Clipboard is empty. Copy the value in Meta and try again.'; return }
    $box.SelectAll()
    $box.Paste()
    $box.ClearUndo()
  } catch { $status.Text = 'Could not paste. Click inside the field and press Ctrl+V.' }
}
$pasteSecret.Add_Click({Set-SetupPaste $secret})
$pasteToken.Add_Click({Set-SetupPaste $token})
$secret.Add_TextChanged({Update-SetupFields})
$token.Add_TextChanged({Update-SetupFields})
Update-SetupFields
$submit.Add_Click({
  try {
    $submit.Enabled = $false
    $form.UseWaitCursor = $true
    $status.ForeColor = [Drawing.Color]::LightSteelBlue
    $action = if ($script:checked) { 'save' } else { 'check' }
    $status.Text = if ($script:checked) { 'Saving on this PC...' } else { 'Checking the Page with Meta...' }
    $form.Refresh()
    $request = @{action=$action; secret=$secret.Text; token=$token.Text} | ConvertTo-Json -Compress
    [Console]::Out.WriteLine($request)
    [Console]::Out.Flush()
    $response = [Console]::In.ReadLine()
    if (!$response) { $form.Close(); return }
    $result = ConvertFrom-Json -InputObject $response
    if ($result.saved) { $form.DialogResult = 'OK'; $form.Close(); return }
    if ($result.error) {
      $script:checked = $false
      $submit.Text = 'Check Page'
      $status.ForeColor = [Drawing.Color]::PeachPuff
      $status.Text = $result.error
    } else {
      $status.ForeColor = [Drawing.Color]::Aquamarine
      $status.Text = "Confirm this Page before saving." + [Environment]::NewLine + $result.page + '  (' + $result.id + ')'
      $script:checked = $true
      $submit.Text = 'Save and connect'
    }
  } catch {
    $status.Text = 'Connection interrupted. Close this window and check the terminal.'
  } finally {
    $form.UseWaitCursor = $false
    $submit.Enabled = $true
  }
})
try { [void]$form.ShowDialog() } finally { $form.Dispose() }
