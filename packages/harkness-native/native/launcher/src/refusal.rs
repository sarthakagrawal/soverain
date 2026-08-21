#![deny(unsafe_code)]

#[derive(Debug, Clone, Copy)]
pub enum RefusalClass {
    Cli,
    SpecIo,
    Spec,
    Workspace,
    Anchor,
    Landlock,
    Privilege,
    Descriptor,
    Environment,
    Cwd,
    Exec,
}

impl RefusalClass {
    fn name(self) -> &'static str {
        match self {
            Self::Cli => "cli",
            Self::SpecIo => "spec-io",
            Self::Spec => "spec",
            Self::Workspace => "workspace",
            Self::Anchor => "anchor",
            Self::Landlock => "landlock",
            Self::Privilege => "privilege",
            Self::Descriptor => "descriptor",
            Self::Environment => "environment",
            Self::Cwd => "cwd",
            Self::Exec => "exec",
        }
    }
}

#[derive(Debug)]
pub struct Refusal {
    class: RefusalClass,
    detail: String,
}

impl Refusal {
    pub fn new(class: RefusalClass, detail: impl Into<String>) -> Self {
        Self { class, detail: detail.into() }
    }
}

impl std::fmt::Display for Refusal {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let detail = self.detail.replace(['\r', '\n'], " ");
        write!(formatter, "launcher-refusal: {}: {}", self.class.name(), detail)
    }
}
