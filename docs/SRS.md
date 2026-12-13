# COAL OPERATIONS — Software Requirements Specification (SRS)

Version: 1.1 · Application type: browser-based 3D coal mining simulation · Language: TypeScript · Graphics API: WebGPU · Design philosophy: mobile-first

> Source: design specification supplied by the project owner. Reproduced for reference; the implementation state of each requirement is tracked in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).

---

## 1. Game backstory

The player inherits a coal mining operation from his grandfather. His grandfather spent his entire life in the coal industry. Mining wasn't simply his occupation; it was his passion, his livelihood, and the legacy he wanted to leave behind. He started with very little, gradually building a mining operation through years of hard work, determination and experience. He understood the land, knew how to recognize coal formations, respected the machinery, and believed that a successful mine was built through good people, reliable equipment and hard work.

Over the years he established a small but productive operation consisting of:

- An active surface strip mine.
- A small underground coal mine.
- A coal processing facility.
- Equipment maintenance facilities.
- Haul roads and access roads.
- Equipment storage areas.
- Existing mining infrastructure.
- Undeveloped property containing additional coal reserves.

As his health declined, his ability to operate the mine became increasingly limited. Eventually he passed away, leaving the operation to his grandson. The player now inherits everything: the property, the mining rights, the equipment, the existing operations, the employees, the financial obligations, and the responsibility of preserving his grandfather's legacy.

The operation is functional but aging. Some equipment needs attention, infrastructure requires investment, and there are opportunities to expand. The grandfather left behind personal notes, old mining maps, geological surveys, photographs and records documenting the history of the operation. These items gradually reveal the history of the mine and provide clues about unexplored coal reserves and potential expansion opportunities.

The player must decide what kind of mining operation to build. Will he preserve his grandfather's original operation, modernize it, expand into underground mining, or develop a much larger mining company? The ultimate objective is to build a successful mining operation while preserving the legacy of the man who started it. The grandfather's passion for coal mining should remain a recurring theme throughout the game.

## 2. Project overview

Develop a realistic, browser-based 3D coal mining simulation. The player inherits a mining property containing an active surface mine and a small underground mine. The player must be able to:

- Operate heavy equipment.
- Explore the mining property.
- Excavate and transport materials.
- Extract coal.
- Design underground workings.
- Hire and manage employees.
- Manage production.
- Maintain equipment.
- Respond to MSHA inspections.
- Expand the mining operation.

The game must support both direct player operation and autonomous mine management. The world must be physically interactive and persistent.

## 3. Mobile-first design requirements

The application must be designed for mobile devices first. Mobile functionality must not be treated as a simplified version of the desktop experience. The complete game interface and primary gameplay systems must be usable on touchscreen devices.

### 3.1 Supported devices

- Primary: iPhone, Android phones, iPad, Android tablets.
- Secondary: desktop computers, laptops, touchscreen computers.

The interface must adapt to different screen sizes and orientations.

### 3.2 Touch controls

Implement touchscreen controls for: character movement, camera rotation, running, interacting with objects, entering and exiting vehicles, vehicle steering, acceleration, braking, equipment operation, excavator hydraulics, menu navigation, and object selection. Use configurable virtual controls, appropriately sized for touch. Avoid requiring precise mouse movements or keyboard shortcuts for essential gameplay.

### 3.3 Character controls

A mobile movement interface consisting of: virtual movement joystick, camera look control, interaction button, jump or crouch controls where appropriate, and context-sensitive action buttons.

### 3.4 Vehicle controls

Vehicle controls must adapt to the equipment being operated, and be configurable with different layouts.

- Excavator: track movement, upper structure rotation, boom, stick, bucket.
- Haul truck: steering, acceleration, braking, reverse, gear selection, dump control.
- Bulldozer: steering, acceleration, braking, blade elevation, blade tilt.

### 3.5 Mobile interface

A responsive industrial-style interface. Management screens must work on small displays without excessive horizontal scrolling. Use: collapsible navigation, responsive panels, bottom navigation where appropriate, touch-friendly dialogs, contextual action menus, scrollable data views, expandable information panels. The gameplay HUD must remain readable without unnecessarily obstructing the 3D environment.

### 3.6 Orientation

Support portrait and landscape. Landscape is preferred for driving and equipment operation. Portrait must remain usable for management, inventory, employee management and general navigation.

### 3.7 Mobile performance

Optimize for mobile GPU and memory limits. Implement: dynamic resolution scaling, configurable graphics quality, adaptive shadow quality, terrain LOD, texture streaming, particle quality scaling, reduced simulation detail for distant objects, efficient memory management, battery-conscious background processing. The game must remain playable on supported mobile hardware.

## 4. Technical requirements

### 4.1 Platform

Browser-based; TypeScript; WebGPU rendering; mobile-first; responsive interface; touchscreen input; keyboard and mouse support; game controller support where practical; persistent game saves.

### 4.2 Architecture

A modular architecture. Required subsystems: rendering, physics, terrain, geology, weather, environment, vehicles, vehicle AI, navigation, character controller, underground mining, worker AI, mining operations, economy, equipment maintenance, safety and inspections, audio, user interface, input management, save/load.

### 4.3 Performance

Support large environments while managing limited mobile resources. Implement: level of detail, terrain chunking, frustum culling, occlusion culling, asset streaming, simulation LOD, GPU instancing, asynchronous processing, background workers where supported, adaptive graphics settings. WebGPU availability must be checked before starting the game; provide a compatibility message when the required graphics capabilities are unavailable.

## 5. Graphics and world rendering

Realistic industrial environments. Required features: physically based rendering, dynamic lighting, realistic shadows, ambient occlusion, atmospheric scattering, volumetric fog, dynamic sky, day/night lighting, realistic water, reflective and wet surfaces, high-quality terrain materials, realistic vegetation, particle effects, distance-based detail.

Materials must include: coal, sandstone, shale, limestone, clay, topsoil, soil, gravel, mud, rock, steel, concrete, rubber, water. Materials must respond to environmental conditions.

## 6. Terrain and geological system

The terrain must be physically interactive and excavatable.

### 6.1 Geological layers

Realistic layers: topsoil, weathered soil, clay, sandstone, shale, interburden, coal seams, underlying rock formations. Geological properties vary throughout the property. Each material has identifiable physical properties: density, hardness, moisture, friction, cohesion, material classification. Coal seams have variable thickness, elevation and geological structure. Include geological irregularities and faults.

### 6.2 Excavation

The player must be able to: dig holes, create trenches, remove overburden, expose geological layers, extract coal, construct benches, construct ramps, create highwalls, create spoil piles, modify existing terrain, create underground tunnels. Excavation must modify actual terrain geometry and collision. Excavated material must retain its geological identity. Terrain modifications must affect navigation, drainage and ground stability.

### 6.3 Material handling

Track materials transferred between: excavators, haul trucks, stockpiles, dump locations, processing facilities.

## 7. Ground and terrain physics

Terrain types with different physical properties: dry soil, wet soil, loose gravel, compacted roads, mud, sandstone, shale, coal, rock. Implement: surface friction, soil compaction, ground deformation, tire impressions, track impressions, rut formation, vehicle traction, slope stability, soil displacement, water saturation. Heavy equipment must interact with the ground according to its weight and physical characteristics.

## 8. Weather and environmental simulation

Weather affects both the visual environment and physical simulation. Conditions: clear, cloudy, overcast, rain, heavy rain, thunderstorms, fog, snow, wind, freezing temperatures.

Rain must affect: surface moisture, ground traction, mud formation, water accumulation, drainage, erosion, visibility, vehicle braking, excavation conditions. Wind must influence: dust, smoke, rain direction, snow, vegetation, loose particles.

## 9. Time and sun cycle

A realistic astronomical day/night cycle. Calculate the sun's position using geographic latitude, longitude, date, time, seasonal variation and the Earth's axial tilt. Include sunrise, sunset, twilight, nighttime, seasonal daylight variation, dynamic shadows, dynamic lighting. Allow the player to adjust simulation speed.

## 10. Player character

Direct control of a character. Support: first-person camera, third-person camera, walking, running, crouching, jumping where appropriate, object interaction, opening doors, entering vehicles, exiting vehicles, operating machinery. The player must be able to explore the entire surface operation and underground mine.

## 11. Heavy equipment

The player must operate heavy mining equipment directly.

- Surface: hydraulic excavators, rope shovels, bulldozers, wheel loaders, articulated dump trucks, rigid-frame haul trucks, motor graders, water trucks, drilling rigs, scrapers, compactors, service vehicles.
- Underground: continuous miners, shuttle cars, roof bolters, underground loaders, underground haulage vehicles, personnel carriers, utility vehicles.

Each vehicle must have realistic dimensions, weight, engine, transmission, steering, braking, suspension, drivetrain, tires or tracks, fuel consumption, wear, damage and maintenance. Equipment controls must adapt to touchscreen and desktop input.

## 12. Vehicle navigation and AI

Vehicles must autonomously navigate the mining property. Navigation considers: existing roads, terrain elevation, road width, road surface, vehicle dimensions, turning radius, maximum grade, traction, obstacles, water, other vehicles, road restrictions. When a suitable road exists, vehicles prefer following it. Vehicles dynamically recalculate routes when roads become blocked or terrain changes.

Autonomous tasks: traveling to excavation sites, positioning beneath excavators, waiting for loading, transporting materials, dumping materials, returning to loading locations, refueling, parking, reporting mechanical problems.

## 13. Underground mine

The property contains an existing underground coal mine that the player can explore and expand.

### 13.1 Mine design

Construction of: main entries, crosscuts, room-and-pillar layouts, panels, belt entries, travelways, ventilation entries, equipment areas, escape routes, utility infrastructure. Underground workings generate actual 3D geometry.

### 13.2 Mining operations

Room-and-pillar mining: entry development, crosscut development, coal extraction, pillar preservation, roof support, roof bolting, shuttle car transportation, belt transportation.

### 13.3 Underground safety

Ventilation, main ventilation fans, auxiliary ventilation, airflow, methane / carbon monoxide / oxygen / dust monitoring, water accumulation, emergency exits, underground communications, electrical infrastructure, fire detection.

## 14. Employee management

Hire and manage workers. Attributes: name, job title, experience, qualifications, training, salary, work schedule, fatigue, productivity, safety record. Job categories: equipment operators, truck drivers, mechanics, electricians, miners, roof bolters, belt operators, supervisors, safety personnel, engineers, maintenance personnel. Workers perform actual assigned jobs using the world navigation and simulation systems. Support work shifts, task assignments, breaks, fatigue, productivity, skill progression, training, qualifications.

## 15. MSHA inspections and safety

MSHA inspectors visit the mine through randomized inspection events. They examine: surface and underground operations, equipment, maintenance records, employee qualifications, training records, ventilation, dust monitoring, emergency equipment, roof conditions, electrical systems, safety documentation. Violations may result in citations, financial penalties, corrective actions, equipment shutdowns, production delays, operational restrictions. The simulation should distinguish gameplay rules from actual MSHA regulations.

## 16. Mining production and economy

A complete mining business simulation. Track: coal production, overburden removal, material transportation, coal processing, fuel consumption, equipment operating costs, employee salaries, maintenance costs, electricity, supplies, permits, contracts, revenue, operating expenses.

A coal processing facility with: raw coal receiving, crushing, screening, washing, material separation, conveyor systems, product stockpiles, waste handling. Track coal quality: ash, sulfur, moisture, heating value.

## 17. Equipment maintenance

Equipment experiences wear and mechanical failures: engine wear, hydraulic wear, tire damage, track wear, brake wear, overheating, fluid leaks, mechanical failures, fuel consumption. Maintenance requires personnel, replacement parts, time and money.

## 18. Particle effects

Excavation dust, vehicle dust, falling rock, coal fragments, mud splashes, rain, snow, smoke, exhaust, steam, sparks, welding, blasting, underground dust, water spray. Particles respond to wind and precipitation.

## 19. Audio

Spatial environmental and machinery audio: diesel engines, hydraulic pumps, excavator tracks, haul trucks, backup alarms, air brakes, conveyor systems, crushers, ventilation fans, drilling equipment, blasting, rain, thunder, wind, footsteps, underground ambience.

## 20. User interface

A professional industrial-style responsive interface prioritising mobile usability. Required screens: mine overview, equipment fleet, employee management, production statistics, financial management, maintenance, underground mine planning, safety management, MSHA inspections, contracts, property expansion, world map. The gameplay HUD adapts to screen dimensions and avoids unnecessarily obstructing the 3D environment.

## 21. Property expansion

Expansion options: additional surface mining areas, new underground panels, additional haul roads, processing plant upgrades, larger stockpiles, equipment purchases, employee facilities, maintenance facilities, water management infrastructure, ventilation infrastructure. Expansion involves costs, planning and infrastructure requirements.

## 22. Save and load

Persistent saves of: player position, world state, terrain modifications, geological data, equipment locations, equipment condition, employees, employee assignments, underground mine geometry, roads, stockpiles, production, finances, weather, time and date, inspection history. Use versioned save formats and efficient terrain persistence.

## 23. Development requirements

Development must be incremental. Each subsystem must be implemented, tested and integrated before expanding into dependent systems. Maintain technical documentation, architecture documentation, development roadmap, implementation status, known issues and automated tests. The application must remain runnable throughout development. Do not substitute visual approximations for required simulation functionality. Do not claim functionality is implemented unless it is operational.

## 24. Initial development milestone

The first playable milestone must include:

1. A realistic outdoor strip mine.
2. Geological terrain with multiple visible layers.
3. Physically interactive excavation.
4. Actual material removal.
5. A controllable player character.
6. Touchscreen character controls.
7. A functioning excavator.
8. Touchscreen excavator controls.
9. A functioning haul truck.
10. Excavated material loading.
11. Material transportation.
12. Material dumping.
13. A functional road network.
14. Autonomous road-following vehicle navigation.
15. Dynamic weather.
16. A functioning day/night cycle.
17. Persistent terrain modifications.
18. Responsive mobile interface.

## 25. Final objective

Create a realistic and immersive coal mining simulation that begins with the inheritance of a grandfather's lifelong mining operation. The player must be able to personally operate heavy equipment, excavate terrain, expose geological formations, transport materials, construct underground workings, hire employees, manage production, respond to MSHA inspections, and expand the inherited business. The world must be physically interactive and persistent. The game must be designed mobile-first while retaining a full-featured desktop experience. The central theme is preserving and expanding the mining legacy left behind by the player's grandfather. The experience should make the player feel that they are continuing something their grandfather spent his entire life building.
