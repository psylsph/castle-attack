# Siege by Trebuchet
## Updated Game Design & Technical Specification

**Version:** 2.0  
**Platform:** Web-based 3D game  
**Rendering:** Three.js  
**Physics:** Rapier.js  
**3D Modelling:** Blender  
**Language:** TypeScript  
**Build:** Vite  

---

# 1. Overview

Siege by Trebuchet is a browser-based 3D physics puzzle game in which players operate medieval siege engines to destroy castles and fortifications.

Players must judge projectile trajectories, select appropriate ammunition, identify structural weaknesses and bring down increasingly complex castle structures using a limited number of shots.

The game combines:

- Physics-based projectile gameplay.
- Destructible 3D castle structures.
- Modular medieval environments.
- Upgradable trebuchets.
- Multiple ammunition types.
- Level progression and scoring.
- Increasingly challenging castle designs.

The game should have a colourful, polished, slightly stylised 3D visual appearance, sitting somewhere between a premium casual mobile game and a physics-based strategy puzzle.

The experience should be accessible to casual players while offering enough physics and structural complexity to reward experimentation and skill.

The game runs entirely in the browser. The initial MVP should work without requiring a player account or backend service.

---

# 2. Design Pillars

## 2.1 Satisfying Destruction

Castle destruction is the central gameplay experience.

Players should be able to watch walls collapse, towers topple, wooden structures break apart and stone blocks tumble realistically.

Destruction should feel physical and understandable rather than relying on scripted animations.

## 2.2 Readable 3D Environments

The player must be able to understand the castle's construction and identify possible weak points.

Important structural components should be visually distinguishable.

## 2.3 Accessible Physics Gameplay

The player should be able to understand how to aim and fire without needing advanced knowledge of projectile physics.

Optional trajectory assistance should help players learn the mechanics.

## 2.4 Reusable Content

Levels should be assembled using reusable 3D assets and configurable physics properties.

New castles and environments should primarily be created through level definitions rather than bespoke programming.

## 2.5 Progressive Complexity

Early levels introduce basic aiming and destruction.

Later levels introduce reinforced structures, multiple materials, wind, more complex trebuchets and specialised ammunition.

---

# 3. Target Platforms

- Desktop browsers: Chrome, Firefox, Safari and Edge.
- Mobile browsers: iOS Safari and Android Chrome.
- Tablet browsers.
- Responsive layouts for landscape and portrait displays.

The game should use WebGL through Three.js.

WebGPU may be considered as a future enhancement but must not be required for the initial release.

---

# 4. Technology Stack

## 4.1 Client Application

| Component | Technology |
|---|---|
| Programming language | TypeScript 5+ |
| 3D rendering | Three.js |
| Physics engine | Rapier.js |
| 3D asset creation | Blender |
| Asset format | glTF / GLB |
| Build tooling | Vite |
| UI | HTML, CSS and TypeScript |
| UI framework | Optional React |
| Data format | JSON |
| Testing | Vitest and Playwright |

## 4.2 Physics

Use Rapier.js as the primary physics engine.

Rapier provides:

- Rigid-body physics.
- Collision detection.
- Collision groups.
- Fixed and dynamic bodies.
- Joints and constraints.
- Sleeping bodies.
- Raycasting.
- Efficient simulation.

Physics should operate independently from rendering.

The physics simulation should use a fixed timestep, ideally 60 Hz, with rendering interpolated between physics updates.

## 4.3 Backend

The backend architecture should retain the original server-backed design as a future expansion.

| Component | Technology |
|---|---|
| Runtime | Node.js 20+ |
| Framework | Express or NestJS |
| Database | PostgreSQL |
| ORM | Prisma |
| Authentication | JWT / OAuth |
| Validation | Zod |
| Real-time transport | WebSocket / Socket.IO |
| Caching | Redis, if required |

The initial MVP should not require a backend.

Local progression should use browser storage, with an architecture that allows later migration to server-side persistence.

---

# 5. High-Level Architecture

```text
Browser
 |
 +-- Three.js Rendering
 |    |
 |    +-- Scene Management
 |    +-- Camera
 |    +-- Lighting
 |    +-- Materials
 |    +-- Animation
 |    +-- Visual Effects
 |
 +-- Rapier Physics
 |    |
 |    +-- Trebuchet Physics
 |    +-- Projectile Physics
 |    +-- Castle Physics
 |    +-- Collision Detection
 |    +-- Destruction
 |
 +-- Game Logic
 |    |
 |    +-- Level Management
 |    +-- Ammunition
 |    +-- Scoring
 |    +-- Progression
 |    +-- Win/Loss Conditions
 |
 +-- Asset Management
 |    |
 |    +-- GLB Models
 |    +-- Textures
 |    +-- Audio
 |    +-- Environment Assets
 |
 +-- User Interface
      |
      +-- Main Menu
      +-- Level Selection
      +-- Gameplay Controls
      +-- Results
      +-- Settings
```

The rendering, physics and game logic layers must remain separate.

Three.js should not be responsible for determining gameplay outcomes.

Rapier should be responsible for physical simulation.

The game logic layer should coordinate physics events, damage, scoring and progression.

---

# 6. Visual Direction

## 6.1 Overall Art Style

The game should use a stylised, detailed 3D medieval aesthetic.

Visual characteristics:

- Warm natural lighting.
- Detailed stonework.
- Rich wooden textures.
- Strong, readable silhouettes.
- Colourful banners and decorations.
- Slightly exaggerated architectural proportions.
- Attractive environmental backgrounds.
- Clear visual feedback during destruction.

Avoid overly realistic or dark medieval imagery.

The game should feel inviting, colourful and fun.

## 6.2 Colour Palette

Suggested palette:

| Element | Colour |
|---|---|
| Castle stone | Warm grey |
| Aged stone | Beige / sandstone |
| Timber | Warm brown |
| Roof tiles | Terracotta red |
| Banners | Deep red |
| Metal | Dark iron |
| Grass | Natural green |
| Sky | Bright blue |
| Explosions | Orange / yellow |

## 6.3 Camera

Use a perspective camera.

The default gameplay view should provide a clear side-on view of the trebuchet and castle while retaining enough perspective to show the 3D construction.

Camera controls:

- Pan horizontally.
- Zoom in and out.
- Limited vertical movement.
- Reset to the default gameplay position.
- Optional automatic camera tracking during projectile flight.

The player should be able to inspect castle structures before firing.

The camera must not move so far that the player loses track of the trebuchet or target.

## 6.4 Lighting

Use a combination of:

- Hemisphere lighting.
- Directional sunlight.
- Ambient lighting.
- Shadows from the directional light.

Use baked or simplified lighting for static environmental elements where appropriate.

Dynamic shadows should be reserved for important objects and moving components.

---

# 7. Blender Asset Pipeline

Blender is the primary tool for creating detailed 3D game assets.

All reusable models should be exported in GLB format.

Three.js will load and display these models using GLTFLoader.

## 7.1 Modelling Principles

Assets should be designed for reuse.

Models should:

- Have sensible origins and pivot points.
- Use consistent scale.
- Have clean geometry.
- Use optimised polygon counts.
- Use reusable materials.
- Avoid unnecessary modifiers in exported geometry.
- Be suitable for real-time browser rendering.

Models should be organised into logical collections.

## 7.2 Modular Castle Assets

Castles should be constructed from reusable components.

Required assets:

### Walls

- Straight wall sections.
- Short wall sections.
- Tall wall sections.
- Reinforced wall sections.
- Damaged wall sections.
- Battlement sections.
- Wall corner sections.
- Wall foundations.

### Towers

- Square towers.
- Round towers.
- Small towers.
- Large towers.
- Tower roofs.
- Tower battlements.
- Tower floors.
- Tower foundations.

### Gatehouses

- Basic gatehouse.
- Reinforced gatehouse.
- Wooden gates.
- Iron-reinforced gates.
- Portcullis.
- Gatehouse roof.
- Decorative archways.

### Roofs

- Flat roofs.
- Sloped roofs.
- Conical tower roofs.
- Wooden roofs.
- Tile roofs.

### Decorations

- Flags.
- Banners.
- Shields.
- Torches.
- Windows.
- Doors.
- Wooden supports.
- Decorative stonework.

## 7.3 Trebuchet Models

Create several trebuchet variants.

### Basic Trebuchet

- Wooden support frame.
- Throwing arm.
- Pivot.
- Counterweight.
- Sling.
- Projectile attachment.

### Heavy Trebuchet

- Larger support frame.
- Longer throwing arm.
- Larger counterweight.
- Reinforced joints.

### Advanced Trebuchet

- Reinforced timber construction.
- Larger throwing arm.
- Improved sling.
- Decorative metal fittings.

The throwing arm, counterweight and sling must be separate objects with appropriate origins so that they can be animated and physically controlled.

## 7.4 Ammunition Models

Create individual models for:

- Stone ball.
- Fire pot.
- Plague barrel.
- Explosive barrel.
- Chain shot.
- Spiked ball.

Each model should have a consistent visual scale and a clearly defined physics collision shape.

## 7.5 Environmental Assets

Create reusable environment models:

- Grass and terrain.
- Rocks.
- Trees.
- Bushes.
- Wooden fences.
- Roads.
- Water.
- Mountains.
- Small buildings.
- Siege equipment.

## 7.6 Asset Export

Use GLB as the standard asset format.

Recommended directory structure:

```text
public/
  assets/
    models/
      castles/
        walls/
        towers/
        gates/
        roofs/
        decorations/
      trebuchets/
      ammunition/
      environment/
      effects/
    textures/
    audio/
    ui/
    backgrounds/
```

The asset pipeline should support loading models asynchronously and caching them.

---

# 8. Modular Castle Construction

This is a fundamental design requirement.

A castle should not be represented by one large static 3D model.

Instead, castles should be assembled from individual modular components.

Each component has:

- A visual model.
- A physics collider.
- A material type.
- Health.
- Mass.
- Damage properties.
- Structural connections.
- Optional destruction behaviour.

A castle is effectively a collection of interconnected physics objects.

## 8.1 Structural Components

Examples:

- Stone blocks.
- Wooden beams.
- Roof sections.
- Tower sections.
- Battlements.
- Gate sections.
- Reinforced supports.

## 8.2 Structural Connections

Components can be connected using Rapier joints or other defined structural relationships.

Supported connection types:

- Fixed.
- Revolute.
- Rope.
- Spring.

Not every visual connection needs a physical joint.

The implementation should avoid excessive constraints, which can negatively affect simulation stability.

## 8.3 Structural Integrity

When a supporting component is destroyed, connected components should be allowed to fall naturally.

The game should not rely exclusively on scripted collapse animations.

However, structural dependencies should be configurable to ensure that designed castles behave predictably.

## 8.4 Damage States

Each destructible component should support:

1. Undamaged.
2. Damaged.
3. Critically damaged.
4. Destroyed.

Damage may be represented using:

- Texture changes.
- Cracks.
- Surface effects.
- Geometry replacement.
- Destruction into smaller physical debris.

For performance, smaller debris should have a limited lifetime and eventually be removed.

---

# 9. Physics Implementation

## 9.1 Physics World

Use Rapier's 3D rigid-body simulation.

Default settings:

- Gravity: configurable per level.
- Fixed timestep: 1/60 second.
- Dynamic bodies for movable objects.
- Fixed bodies for terrain.
- Sleeping enabled.
- Collision groups used to limit unnecessary interactions.

## 9.2 Physics Bodies

### Trebuchet

The trebuchet should consist of separate components.

- Fixed support frame.
- Rotating throwing arm.
- Counterweight.
- Sling.
- Projectile.

The frame should remain fixed during normal operation.

The throwing arm should rotate around a defined pivot.

### Projectiles

Projectiles should use appropriate collider shapes.

Examples:

- Stone ball: sphere collider.
- Barrel: cylinder or compound collider.
- Chain shot: two sphere colliders connected by a joint.
- Spiked ball: sphere collider with simplified collision geometry.

Visual geometry should not automatically be used as the physics collider.

Simplified colliders should be preferred for performance.

### Castle Components

Castle blocks should use box, sphere, capsule or convex hull colliders as appropriate.

Avoid complex triangle-mesh colliders for moving objects.

## 9.3 Materials

| Material | Density | Durability | Behaviour |
|---|---:|---:|---|
| Wood | Low | 100 HP | Breaks easily |
| Stone | Medium | 300 HP | Heavy and brittle |
| Reinforced Stone | High | 600 HP | Very durable |
| Iron | Very high | 1000 HP | Extremely durable |
| Glass | Low | 50 HP | Shatters easily |

The exact physics mass should be derived from collider volume and material density, or explicitly configured where necessary.

## 9.4 Damage Calculation

Damage should be based on projectile impact energy.

A suggested initial model:

```typescript
damage =
  impactEnergy *
  materialDamageMultiplier *
  projectileDamageMultiplier;
```

Impact energy can be estimated from projectile mass and impact velocity.

The implementation should include balancing limits so that extreme velocities do not produce unreasonable damage values.

## 9.5 Destruction

When a component's health reaches zero:

1. Mark the component as destroyed.
2. Remove or disable its original physics body.
3. Spawn appropriate debris.
4. Apply impact forces to nearby objects.
5. Play destruction effects.
6. Update the level's destruction statistics.

Debris should use object pooling where practical.

## 9.6 Performance

- Enable sleeping.
- Pool projectiles and debris.
- Remove objects below world bounds.
- Limit active debris.
- Use simplified collision shapes.
- Avoid unnecessary physics constraints.
- Avoid simulating distant decorative objects.
- Use instancing for repeated static scenery.
- Use Level of Detail for appropriate environmental models.

---

# 10. Trebuchet Mechanics

The trebuchet is the primary gameplay mechanism.

It should operate through a combination of physical simulation and controlled player input.

## 10.1 Adjustable Parameters

### Arm Pullback

- Range: 0–180 degrees from the resting position.
- Default: 45 degrees.
- Higher pullback generally increases stored potential energy.

The player should be able to adjust the arm using a slider or drag interaction.

### Release Angle

- Range: -30 to +30 degrees from horizontal.
- Default: 0 degrees.

### Counterweight Mass

- Range: 100–500 kg.
- Default: 200 kg.

Progression unlocks heavier counterweights.

### Sling Length

- Range: 50–150 units.
- Default: 100 units.

Longer slings can increase release velocity but may make aiming less predictable.

## 10.2 Firing

The firing process:

1. Player selects ammunition.
2. Player sets the trebuchet configuration.
3. Player adjusts arm pullback.
4. Player sets release angle.
5. Player fires.
6. The trebuchet arm moves.
7. The counterweight drops.
8. The sling releases the projectile.
9. Rapier simulates projectile movement and collision.

The firing animation should be driven by the actual physics state.

Avoid making the trebuchet animation purely cosmetic.

## 10.3 Trajectory Prediction

Provide an optional trajectory guide.

The guide should use a ballistic approximation based on:

- Initial velocity.
- Release angle.
- Gravity.
- Wind.

A visual dotted line should indicate the predicted projectile path.

The guide should be recalculated whenever the player changes the firing parameters.

It should be treated as an approximation because actual physics may be affected by sling behaviour and collisions.

## 10.4 Physics Assist

An optional accessibility mode should provide:

- Suggested firing angle.
- Suggested power.
- Trajectory preview.
- Weak-point highlighting.
- Reduced aiming complexity.

---

# 11. Ammunition System

## 11.1 Stone Ball

Default ammunition.

- Mass: 10 kg.
- Damage multiplier: 1.0x.
- Standard impact damage.
- Available from the beginning.

## 11.2 Fire Pot

- Mass: 8 kg.
- Damage multiplier: 0.8x.
- Damage over time.
- 10 damage per second for 5 seconds.
- Unlock: Level 5.

Visual appearance: burning ceramic pot with an orange flame trail.

## 11.3 Plague Barrel

- Mass: 12 kg.
- Damage multiplier: 0.6x.
- Weakens nearby structures.
- Reduces affected material durability by 50% for 10 seconds.
- Unlock: Level 10.

Visual appearance: wooden barrel with green vapour.

## 11.4 Chain Shot

- Mass: 15 kg total.
- Two connected 7.5 kg balls.
- Damage multiplier: 1.2x.
- Wide impact area.
- Unlock: Level 15.

The two balls should be connected using a physics joint.

## 11.5 Explosive Barrel

- Mass: 10 kg.
- Damage multiplier: 2.0x.
- Explosion radius: 100 units.
- Base explosion damage: 500.
- Unlock: Level 20.

Visual appearance: red explosive barrel.

## 11.6 Spiked Ball

Additional ammunition option.

- Heavy impact projectile.
- Increased damage to wooden structures.
- Reduced effectiveness against reinforced stone.
- Unlock through progression.

## 11.7 Ammunition Economy

Players earn ammunition points by completing levels.

Suggested rewards:

| Result | Points |
|---|---:|
| Three stars | 10 |
| Two stars | 7 |
| One star | 5 |

Suggested costs:

| Ammunition | Cost |
|---|---:|
| Stone | Free |
| Fire Pot | 2 |
| Plague Barrel | 3 |
| Chain Shot | 4 |
| Explosive Barrel | 5 |

A daily bonus may award five ammunition points.

The economy should be balanced to avoid making special ammunition feel mandatory.

---

# 12. Environments

Levels should use a range of attractive medieval environments.

## 12.1 Countryside

- Green hills.
- Grass.
- Trees.
- Mountains.
- Blue sky.
- Medieval villages.

## 12.2 Desert

- Sandstone cliffs.
- Dry vegetation.
- Warm lighting.
- Desert fortresses.

## 12.3 Snow

- Snow-covered terrain.
- Pine trees.
- Mountain backgrounds.
- Frozen or icy structures.

## 12.4 Sunset

- Warm orange sky.
- Long shadows.
- Silhouetted castles.
- Dramatic lighting.

Environments should be reusable across multiple levels.

---

# 13. Level Definition Format

Levels should be defined using JSON.

The level format should describe the environment, trebuchet, castle structure, ammunition, objectives and scoring.

Example TypeScript interfaces:

```typescript
interface Vector3 {
  x: number;
  y: number;
  z: number;
}

interface Level {
  id: string;
  name: string;
  description: string;
  version: string;
  difficulty: 1 | 2 | 3 | 4 | 5;

  requiredStars: number;
  maxAmmo: number;
  timeLimit?: number;

  environment: {
    gravity: Vector3;
    wind: Vector3;
    background: string;
    terrain: TerrainDefinition[];
  };

  trebuchet: {
    position: Vector3;
    model: string;
    defaultCounterweightMass: number;
    unlockedFeatures: string[];
  };

  castle: {
    components: CastleComponent[];
    connections: CastleConnection[];
  };

  winConditions: WinCondition[];
  loseConditions: LoseCondition[];

  availableAmmo: string[];
  parScore?: number;
}

interface CastleComponent {
  id: string;
  model: string;
  position: Vector3;
  rotation: Vector3;
  scale: Vector3;

  material: string;
  health: number;

  physics: {
    bodyType: "fixed" | "dynamic";
    collider: string;
    mass?: number;
    friction?: number;
    restitution?: number;
  };

  isTarget?: boolean;
}

interface CastleConnection {
  id: string;
  componentA: string;
  componentB: string;
  type: "fixed" | "revolute" | "rope" | "spring";
  breakForce?: number;
}

interface TerrainDefinition {
  model?: string;
  position: Vector3;
  scale: Vector3;
  material: string;
  collider: string;
}

interface WinCondition {
  type: "destroyPercentage" | "destroySpecific" | "destroyTarget";
  threshold: number;
  targetIds?: string[];
}

interface LoseCondition {
  type: "ammoDepleted" | "timeExpired" | "castleStable";
}
```

## 13.1 Level Example

```json
{
  "id": "level_001",
  "name": "First Strike",
  "description": "Destroy the simple tower.",
  "version": "2.0.0",
  "difficulty": 1,
  "requiredStars": 0,
  "maxAmmo": 3,
  "environment": {
    "gravity": {
      "x": 0,
      "y": -9.81,
      "z": 0
    },
    "wind": {
      "x": 0,
      "y": 0,
      "z": 0
    },
    "background": "countryside_day",
    "terrain": []
  },
  "trebuchet": {
    "position": {
      "x": -10,
      "y": 0,
      "z": 0
    },
    "model": "trebuchet_basic",
    "defaultCounterweightMass": 200,
    "unlockedFeatures": []
  },
  "castle": {
    "components": [
      {
        "id": "base_left",
        "model": "stone_block",
        "position": {
          "x": 5,
          "y": 1,
          "z": 0
        },
        "rotation": {
          "x": 0,
          "y": 0,
          "z": 0
        },
        "scale": {
          "x": 2,
          "y": 1,
          "z": 1
        },
        "material": "stone",
        "health": 300,
        "physics": {
          "bodyType": "dynamic",
          "collider": "box"
        }
      }
    ],
    "connections": []
  },
  "winConditions": [
    {
      "type": "destroyPercentage",
      "threshold": 80
    }
  ],
  "loseConditions": [
    {
      "type": "ammoDepleted"
    }
  ],
  "availableAmmo": [
    "stone"
  ],
  "parScore": 5000
}
```

The level loader should validate the configuration before constructing the physics world.

---

# 14. Gameplay Loop

1. Load the selected level.
2. Construct the environment.
3. Load and position the trebuchet.
4. Assemble the castle from modular components.
5. Initialise Rapier physics.
6. Allow the player to inspect the castle.
7. Select ammunition.
8. Configure the trebuchet.
9. Fire.
10. Simulate the projectile and destruction.
11. Evaluate the castle's remaining structural integrity.
12. Determine whether the player has won or lost.
13. Calculate score and stars.
14. Update progression.
15. Allow retry or progression to the next level.

---

# 15. User Interface

## 15.1 Main Menu

Display:

- Game title.
- Player progression.
- Total stars.
- Ammunition points.
- Level selection.
- Settings.
- Optional player profile.

## 15.2 Level Selection

Display a grid of levels.

Each level should show:

- Level number.
- Level thumbnail.
- Difficulty.
- Star rating.
- Locked/unlocked status.

## 15.3 Gameplay Interface

The gameplay screen should display:

- Level name.
- Pause button.
- Current score.
- Remaining ammunition.
- Selected ammunition.
- Power control.
- Angle control.
- Fire button.

Controls should remain readable without obstructing the 3D scene.

## 15.4 Result Screen

Display:

- Level complete or failed.
- Score.
- Star rating.
- Damage percentage.
- Number of shots used.
- Time taken.
- New unlock notifications.
- Retry button.
- Next level button.
- Return to menu button.

---

# 16. Controls

## Desktop

| Action | Control |
|---|---|
| Camera pan | Mouse drag |
| Camera zoom | Mouse wheel |
| Adjust power | Slider |
| Adjust angle | Slider / arrow keys |
| Select ammunition | Mouse click |
| Fire | FIRE button / Space |
| Pause | Escape |

## Mobile

| Action | Control |
|---|---|
| Camera pan | One-finger drag |
| Camera zoom | Two-finger pinch |
| Adjust power | Touch slider |
| Adjust angle | Touch slider |
| Select ammunition | Tap |
| Fire | Touch button |
| Pause | Pause button |

Controls should be designed for touch from the beginning rather than added as an afterthought.

---

# 17. Scoring and Progression

Each level awards between one and three stars.

Scoring should consider:

- Total structural damage.
- Number of shots used.
- Accuracy.
- Time taken.
- Remaining ammunition.

Progression unlocks:

| Level | Unlock |
|---|---|
| 1–4 | Basic trebuchet |
| 5 | Fire Pot |
| 5–7 | Improved counterweight |
| 8 | Sling adjustments |
| 10 | Plague Barrel |
| 13+ | Advanced trebuchet |
| 15 | Chain Shot |
| 20 | Explosive Barrel |

The system should allow new ammunition and trebuchet upgrades to be introduced without changing the core gameplay engine.

---

# 18. Game Effects and Audio

## 18.1 Visual Effects

Required effects:

- Projectile trails.
- Fire trails.
- Smoke.
- Dust clouds.
- Stone debris.
- Wood splinters.
- Explosions.
- Impact flashes.
- Castle damage effects.
- Falling debris.
- Victory effects.

Effects should be implemented using Three.js particles, instanced meshes or lightweight custom shaders where appropriate.

## 18.2 Audio

Required sounds:

- Trebuchet loading.
- Wood creaking.
- Trebuchet release.
- Projectile flight.
- Stone impact.
- Wood breaking.
- Stone collapse.
- Explosions.
- Fire.
- Victory.
- Defeat.
- UI interactions.

Audio should be spatially positioned where useful.

---

# 19. Performance Requirements

The game must run smoothly in modern desktop and mobile browsers.

Targets:

- 60 FPS on mid-range desktop hardware.
- 30–60 FPS on mid-range mobile devices.
- Initial load below 3 seconds where practical.
- Efficient model and texture loading.
- Limited active physics bodies.
- Minimal unnecessary draw calls.

## 19.1 Optimisation

- Use GLB compression where beneficial.
- Use texture atlases where appropriate.
- Use instanced meshes for repeated scenery.
- Use simplified colliders.
- Use object pooling.
- Use sleeping rigid bodies.
- Limit particle counts.
- Dispose of unused Three.js resources.
- Avoid unnecessary high-resolution textures.
- Use model LOD for distant scenery.

## 19.2 Physics Limits

The number of active physics bodies should be limited.

When a castle collapses, debris should be managed so that the simulation does not become overloaded.

A configurable debris limit should be available.

---

# 20. Backend and Persistence

The initial MVP should use local progression.

Future backend integration should support:

- Player accounts.
- Cloud progression.
- Leaderboards.
- Level definitions.
- High scores.
- Achievements.
- Optional multiplayer or spectator features.

The backend should not stream individual physics updates.

It should receive game events and completed results.

The server should validate submitted results and persist progression.

The original REST API approach can be retained, with level and progression endpoints adapted to the new 3D level definitions.

---

# 21. Development Phases

## Phase 1: Technical Foundation

- Create Vite and TypeScript project.
- Integrate Three.js.
- Integrate Rapier.js.
- Implement basic scene and camera.
- Implement lighting.
- Load a basic GLB model.
- Create a basic physics world.
- Implement desktop and touch input.

## Phase 2: Trebuchet Prototype

- Create or import basic trebuchet model.
- Implement throwing arm pivot.
- Implement counterweight.
- Implement sling.
- Implement projectile.
- Implement firing mechanics.
- Implement camera tracking.
- Add trajectory preview.

## Phase 3: Castle Prototype

- Create modular stone block assets.
- Implement castle assembly.
- Add physics colliders.
- Implement structural connections.
- Implement damage.
- Implement component destruction.
- Implement debris.

## Phase 4: Gameplay

- Implement ammunition selection.
- Implement multiple ammunition types.
- Implement scoring.
- Implement win/loss conditions.
- Implement level definitions.
- Implement local progression.

## Phase 5: Visual Polish

- Improve castle models.
- Add environmental assets.
- Add textures and materials.
- Add particles.
- Add lighting and shadows.
- Add sound effects.
- Improve UI.

## Phase 6: Level Development

- Create the first ten levels.
- Balance difficulty.
- Add new ammunition unlocks.
- Add new trebuchet upgrades.
- Test level solvability.

## Phase 7: Testing and Release

- Test desktop browsers.
- Test mobile browsers.
- Test physics stability.
- Test performance.
- Test progression.
- Fix gameplay issues.
- Deploy to static hosting.

---

# 22. Minimum Viable Product

The MVP should demonstrate the complete core gameplay experience without requiring a backend.

## Required Features

- Three.js 3D rendering.
- Rapier physics.
- One functional trebuchet.
- One working projectile.
- Modular destructible castle.
- Basic impact damage.
- Structural collapse.
- Camera pan and zoom.
- Power and angle controls.
- Ten playable levels.
- Basic scoring.
- One to three star ratings.
- Local progression.
- Desktop and mobile controls.

## Excluded from MVP

- Multiplayer.
- Online leaderboards.
- Player accounts.
- Cloud progression.
- Advanced procedural castle generation.
- Large ammunition selection.
- Monetisation.
- Complex achievements.

---

# 23. Future Expansions

Potential future features:

- Procedural castle generation.
- Additional siege weapons.
- Catapults.
- Ballistae.
- Additional castle environments.
- Weather effects.
- Wind simulation.
- Moving targets.
- Timed challenges.
- Special challenge levels.
- Online leaderboards.
- Player-created levels.
- Level editor.
- Multiplayer siege competitions.

---

# 24. Success Criteria

## Technical

- Stable physics simulation.
- Smooth rendering.
- Cross-browser compatibility.
- Reliable asset loading.
- No major memory leaks.
- Responsive controls.

## Gameplay

- Players understand basic aiming quickly.
- Castle destruction feels satisfying.
- Levels reward experimentation.
- Difficulty increases progressively.
- Ammunition choices provide meaningful variation.

## Visual

- Consistent art direction.
- Recognisable castle silhouettes.
- Readable materials.
- Convincing destruction.
- Attractive environments.

---

# 25. Implementation Principles

1. Keep rendering, physics and game logic separate.
2. Use Blender for detailed reusable 3D assets.
3. Use Three.js for rendering, cameras, lighting and visual effects.
4. Use Rapier.js for all physical simulation.
5. Use modular castle components rather than monolithic castle models.
6. Use simplified physics colliders rather than detailed render meshes.
7. Keep levels data-driven using JSON.
8. Make ammunition and trebuchet upgrades configurable.
9. Optimise for browser performance from the beginning.
10. Keep the MVP independent of a backend.
11. Ensure the game works on desktop and mobile.
12. Prefer actual physical destruction over scripted collapse animations.

---

# 26. Final Technical Direction

The definitive technology choices are:

| Area | Technology |
|---|---|
| Game rendering | Three.js |
| Physics | Rapier.js |
| Modelling | Blender |
| Asset format | GLB / glTF |
| Programming | TypeScript |
| Build system | Vite |
| Level definitions | JSON |
| UI | HTML / CSS / TypeScript |
| Local progression | Browser storage |
| Future backend | Node.js / PostgreSQL |

**The central architectural decision is that Blender creates the visual assets, Three.js renders the game, and Rapier controls the physical world.**

This provides a clean separation between the visual appearance of the game and its physical behaviour, while allowing castles, trebuchets, ammunition and environments to be reused throughout the game.