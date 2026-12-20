Pod::Spec.new do |s|
  s.name           = 'QuTranslate'
  s.version        = '1.0.0'
  s.summary        = 'On-device translation for the notebook (Apple Translation, iOS 18 and newer).'
  s.description    = s.summary
  s.license        = 'MIT'
  s.author         = 'QU Student'
  s.homepage       = 'https://qustudent.net'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'UIKit', 'SwiftUI'
  # Translation exists from iOS 17.4 (sessions from iOS 18): weak, so iOS 16 and 17 still launch.
  s.weak_frameworks = 'Translation'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
