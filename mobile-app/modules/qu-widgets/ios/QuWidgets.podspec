Pod::Spec.new do |s|
  s.name           = 'QuWidgets'
  s.version        = '1.0.0'
  s.summary        = 'Shares the timetable and tasks with the home-screen widgets (App Group) and reloads them.'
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
  # CarPlay: CarPlaySceneDelegate.swift, used only when app.json turns CarPlay on (plugins/withCarApps.ts).
  s.frameworks = 'WidgetKit', 'CarPlay'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
