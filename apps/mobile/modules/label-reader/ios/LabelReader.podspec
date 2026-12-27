Pod::Spec.new do |s|
  s.name           = 'LabelReader'
  s.version        = '1.0.0'
  s.summary        = "Sovafit's nutrition label reader (Apple Vision, on the phone)."
  s.description    = "Reads the text of a nutrition label photo with each word's position. Nothing is sent anywhere."
  s.license        = 'UNLICENSED'
  s.author         = 'Sovafit'
  s.homepage       = 'https://sovafit.app'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Vision', 'ImageIO', 'CoreGraphics'
  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
